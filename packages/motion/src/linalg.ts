// The little linear algebra two-camera geometry needs: symmetric eigenvectors by Jacobi rotations, and a 3×3 SVD
// built on them. Matrices are arrays of rows.
import { cross, dot, normalize, scale, sub, v } from "./vec";
import type { Vec3 } from "./vec";

export type Matrix = number[][];

export const identity = (size: number): Matrix =>
  Array.from({ length: size }, (_row, row) =>
    Array.from({ length: size }, (_col, col) => (row === col ? 1 : 0)),
  );

const entry = (matrix: Matrix, row: number, col: number): number => matrix[row]?.[col] ?? 0;

const setEntry = (matrix: Matrix, at: readonly [number, number], value: number): void => {
  const row = matrix[at[0]];
  if (row) {
    row[at[1]] = value;
  }
};

export const transpose = (matrix: Matrix): Matrix =>
  (matrix[0] ?? []).map((_value, col) => matrix.map((row) => row[col] ?? 0));

const dotRows = (one: readonly number[], other: readonly number[]): number =>
  one.reduce((sum, value, k) => sum + value * (other[k] ?? 0), 0);

export const multiply = (left: Matrix, right: Matrix): Matrix => {
  const columns = transpose(right);
  return left.map((row) => columns.map((col) => dotRows(row, col)));
};

/** A 3×3 matrix times a vector. */
export const apply = (matrix: Matrix, vec: Vec3): Vec3 => {
  const row = (i: number) =>
    entry(matrix, i, 0) * vec.x + entry(matrix, i, 1) * vec.y + entry(matrix, i, 2) * vec.z;
  return v(row(0), row(1), row(2));
};

interface Turn {
  readonly pair: readonly [number, number];
  readonly cos: number;
  readonly sin: number;
}

/** Turns columns `pair` of a matrix by a plane rotation: M J. */
const turnColumns = (matrix: Matrix, turn: Turn): void => {
  const [first, second] = turn.pair;
  for (let k = 0; k < matrix.length; k++) {
    const one = entry(matrix, k, first);
    const other = entry(matrix, k, second);
    setEntry(matrix, [k, first], turn.cos * one - turn.sin * other);
    setEntry(matrix, [k, second], turn.sin * one + turn.cos * other);
  }
};

/** Turns rows `pair` of a matrix by the same rotation, transposed: Jᵀ M. */
const turnRows = (matrix: Matrix, turn: Turn): void => {
  const [first, second] = turn.pair;
  for (let k = 0; k < matrix.length; k++) {
    const one = entry(matrix, first, k);
    const other = entry(matrix, second, k);
    setEntry(matrix, [first, k], turn.cos * one - turn.sin * other);
    setEntry(matrix, [second, k], turn.sin * one + turn.cos * other);
  }
};

/** One Jacobi rotation zeroing the off-diagonal entry `pair` of `sym`, applied to the running eigenvectors too. */
const rotateAway = (sym: Matrix, vectors: Matrix, pair: readonly [number, number]): void => {
  const [first, second] = pair;
  const theta =
    (entry(sym, second, second) - entry(sym, first, first)) / (2 * entry(sym, first, second));
  const tangent = Math.sign(theta || 1) / (Math.abs(theta) + Math.sqrt(theta * theta + 1));
  const cos = 1 / Math.sqrt(tangent * tangent + 1);
  const turn = { pair, cos, sin: tangent * cos };
  turnColumns(sym, turn);
  turnRows(sym, turn);
  turnColumns(vectors, turn);
};

const offDiagonal = (sym: Matrix): number =>
  sym.reduce((sum, row, i) => sum + dotRows(row, row) - entry(sym, i, i) ** 2, 0);

const pairsOf = (size: number): (readonly [number, number])[] =>
  Array.from({ length: size }, (_row, first) =>
    Array.from({ length: size - first - 1 }, (_col, k) => [first, first + k + 1] as const),
  ).flat();

/** Eigenvalues (ascending) and unit eigenvectors (as columns, matching) of a symmetric matrix. */
export const symmetricEigen = (input: Matrix): { values: number[]; vectors: Matrix } => {
  const sym = input.map((row) => [...row]);
  const vectors = identity(sym.length);
  const pairs = pairsOf(sym.length);
  for (let sweep = 0; sweep < 60 && offDiagonal(sym) > 1e-22; sweep++) {
    pairs
      .filter((pair) => Math.abs(entry(sym, pair[0], pair[1])) > 1e-30)
      .forEach((pair) => {
        rotateAway(sym, vectors, pair);
      });
  }
  const order = [...sym.keys()].sort(
    (first, second) => entry(sym, first, first) - entry(sym, second, second),
  );
  return {
    values: order.map((i) => entry(sym, i, i)),
    vectors: vectors.map((row) => order.map((i) => row[i] ?? 0)),
  };
};

/** The unit vector `x` that makes |A x| least: the eigenvector of AᵀA with the smallest eigenvalue. */
export const nullVector = (rows: Matrix): number[] => {
  const { vectors } = symmetricEigen(multiply(transpose(rows), rows));
  return vectors.map((row) => row[0] ?? 0);
};

const columnOf = (matrix: Matrix, col: number): Vec3 =>
  v(entry(matrix, 0, col), entry(matrix, 1, col), entry(matrix, 2, col));

const fromColumns = (columns: readonly Vec3[]): Matrix =>
  (["x", "y", "z"] as const).map((axis) => columns.map((col) => col[axis]));

export interface Svd {
  /** M = left · diag(values) · rightᵀ, left and right proper rotations. */
  readonly left: Matrix;
  /** Descending; the last can be negative, so that both rotations stay proper. */
  readonly values: readonly number[];
  readonly right: Matrix;
}

/** A 3×3 singular value decomposition. */
export const svd3 = (matrix: Matrix): Svd => {
  const { values, vectors } = symmetricEigen(multiply(transpose(matrix), matrix));
  const first = columnOf(vectors, 2);
  const second = columnOf(vectors, 1);
  const third = cross(first, second);
  const outFirst = normalize(apply(matrix, first));
  // Kept square to the first even when the second singular value is tiny.
  const raw = apply(matrix, second);
  const outSecond = normalize(sub(raw, scale(outFirst, dot(raw, outFirst))));
  const outThird = cross(outFirst, outSecond);
  const size = (i: number) => Math.sqrt(Math.max(0, values[i] ?? 0));
  return {
    left: fromColumns([outFirst, outSecond, outThird]),
    values: [size(2), size(1), dot(apply(matrix, third), outThird)],
    right: fromColumns([first, second, third]),
  };
};

/** The x with M x = rhs, by Gaussian elimination with partial pivoting; zeros where M is singular. */
export const solve = (matrix: Matrix, rhs: readonly number[]): number[] => {
  const rows = matrix.map((row, i) => [...row, rhs[i] ?? 0]);
  const size = rows.length;
  for (let col = 0; col < size; col++) {
    const pivot = rows
      .slice(col)
      .reduce(
        (best, row, k) =>
          Math.abs(row[col] ?? 0) > Math.abs(entry(rows, best, col)) ? col + k : best,
        col,
      );
    [rows[col], rows[pivot]] = [rows[pivot] ?? [], rows[col] ?? []];
    eliminate(rows, col);
  }
  return rows.map((row, i) => {
    const lead = row[i] ?? 0;
    return Math.abs(lead) < 1e-15 ? 0 : (row[size] ?? 0) / lead;
  });
};

/** Clears column `col` from every row but its own. */
const eliminate = (rows: Matrix, col: number): void => {
  const lead = entry(rows, col, col);
  if (Math.abs(lead) < 1e-15) {
    return;
  }
  const pivotRow = rows[col] ?? [];
  rows.forEach((row, i) => {
    const factor = i === col ? 0 : (row[col] ?? 0) / lead;
    row.forEach((value, k) => {
      row[k] = value - factor * (pivotRow[k] ?? 0);
    });
  });
};
