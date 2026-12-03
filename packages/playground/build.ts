import { buildWorldReview } from "./scripts/build-world-review";

// Builds the playground, the game and the 3D page into self-contained files, dist/index.html, dist/game.html, dist/space.html and dist/babylon.html, with the
// files they fetch beside them (the world map's data, dist/world.bin; the novel, dist/war-and-peace.txt; the declaration, dist/udhr.txt).
const page = async (entry: string, html: string, out: string, tag: string): Promise<void> => {
  const result = await Bun.build({
    entrypoints: [new URL(`./src/${entry}`, import.meta.url).pathname],
    target: "browser",
    minify: process.env.NO_MINIFY ? false : true,
    // Files imported for their URL, such as the world map's data, keep their names beside the page.
    naming: { asset: "[name].[ext]" },
    publicPath: "./",
  });
  if (!result.success) {
    for (const log of result.logs) {
      console.error(log);
    }
    process.exit(1);
  }
  const script = (await result.outputs.find((o) => o.kind === "entry-point")!.text()).replace(
    /<\/script/gi,
    "<\\/script",
  );
  for (const asset of result.outputs.filter((o) => o.kind === "asset")) {
    await Bun.write(new URL(`./dist/${asset.path.replace(/^\.\//, "")}`, import.meta.url), asset);
    console.log(`dist/${asset.path.replace(/^\.\//, "")}, ${Math.round(asset.size / 1024)} KB`);
  }
  const source = await Bun.file(new URL(`./src/${html}`, import.meta.url)).text();
  const built = source.replace(tag, () => `<script type="module">${script}</script>`);
  if (built === source) {
    throw new Error(`${html} has no ${entry} script tag to inline`);
  }
  await Bun.write(new URL(`./dist/${out}`, import.meta.url), built);
  console.log(`dist/${out}, ${Math.round(built.length / 1024)} KB`);
};

await page(
  "main.ts",
  "index.html",
  "index.html",
  '<script type="module" src="./main.ts"></script>',
);

await page(
  "game-main.ts",
  "game.html",
  "game.html",
  '<script type="module" src="./game-main.ts"></script>',
);

await page(
  "space-main.ts",
  "space.html",
  "space.html",
  '<script type="module" src="./space-main.ts"></script>',
);

await page(
  "babylon-main.ts",
  "babylon.html",
  "babylon.html",
  '<script type="module" src="./babylon-main.ts"></script>',
);

await page(
  "ar-main.ts",
  "ar.html",
  "ar.html",
  '<script type="module" src="./ar-main.ts"></script>',
);

await page(
  "motion-main.ts",
  "motion.html",
  "motion.html",
  '<script type="module" src="./motion-main.ts"></script>',
);

await page(
  "motion-bench.ts",
  "motion-bench.html",
  "motion-bench.html",
  '<script type="module" src="./motion-bench.ts"></script>',
);

await page(
  "world-main.ts",
  "world.html",
  "world/index.html",
  '<script type="module" src="./world-main.ts"></script>',
);

await page(
  "face-check-main.ts",
  "face-check.html",
  "face-check.html",
  '<script type="module" src="./face-check-main.ts"></script>',
);

await page(
  "lighting/lighting.ts",
  "lighting/lighting.html",
  "lighting.html",
  '<script type="module" src="./lighting.ts"></script>',
);

await Bun.write(
  new URL("./dist/lighting-floor.png", import.meta.url),
  Bun.file(new URL("./src/lighting/lighting-floor.png", import.meta.url)),
);

await page(
  "breakable/main.ts",
  "breakable/index.html",
  "breakable.html",
  '<script type="module" src="./main.ts"></script>',
);

await page(
  "rules/main.ts",
  "rules/index.html",
  "rules.html",
  '<script type="module" src="./main.ts"></script>',
);

await buildWorldReview();

// The motion lab's calibration worker, a file beside its page (see src/motion/rig-worker.ts).
const calibrateWorker = await Bun.build({
  entrypoints: [new URL("./src/motion/calibrate-worker.ts", import.meta.url).pathname],
  target: "browser",
  minify: process.env.NO_MINIFY ? false : true,
});
if (!calibrateWorker.success) {
  for (const log of calibrateWorker.logs) {
    console.error(log);
  }
  process.exit(1);
}
for (const output of calibrateWorker.outputs) {
  await Bun.write(new URL("./dist/motion-calibrate.js", import.meta.url), output);
}

// Keep large vision runtimes outside the inline application bundle, at stable
// relative URLs so GitHub Pages works under any repository base path.
await Bun.write(
  new URL("./dist/ar-vendor/opencv.js", import.meta.url),
  Bun.file(import.meta.resolve("@techstark/opencv-js/dist/opencv.js").replace("file://", "")),
);

for (const name of [
  "vision_wasm_internal.js",
  "vision_wasm_internal.wasm",
  "vision_wasm_nosimd_internal.js",
  "vision_wasm_nosimd_internal.wasm",
]) {
  const root = new URL("./", import.meta.resolve("@mediapipe/tasks-vision"));
  await Bun.write(
    new URL(`./dist/ar-vendor/mediapipe/${name}`, import.meta.url),
    Bun.file(new URL(`wasm/${name}`, root)),
  );
}

// Fetch each fixed, checksum-verified model at build time, so the deployed app needs only its own static origin (no
// Google requests from the user's camera page). A model already in .ar-cache, or at the path the environment names,
// is used as it is, once its checksum matches.
const MODELS = "https://storage.googleapis.com/mediapipe-models";

const vendorModel = async (model: {
  file: string;
  path: string;
  sha256: string;
  local?: string | undefined;
}) => {
  const cache = new URL(`./.ar-cache/${model.file}`, import.meta.url);
  const local = Bun.file(model.local || cache);
  const bytes = (await local.exists())
    ? new Uint8Array(await local.arrayBuffer())
    : await (async () => {
        const response = await fetch(`${MODELS}/${model.path}`);
        if (!response.ok) {
          throw new Error(`${model.file} download failed: ${response.status}`);
        }
        return new Uint8Array(await response.arrayBuffer());
      })();
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== model.sha256) {
    throw new Error(`${model.file} SHA-256 mismatch`);
  }
  await Bun.write(cache, bytes);
  await Bun.write(new URL(`./dist/ar-vendor/${model.file}`, import.meta.url), bytes);
};

// The hands, for the AR page and the motion lab; the face, for looking through the 3D page's screen with your head and
// for the lab's face; the body, for the lab; and objects (EfficientDet-Lite0, Apache 2.0), for the lab's real objects.
await vendorModel({
  file: "hand_landmarker.task",
  path: "hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task",
  sha256: "fbc2a30080c3c557093b5ddfc334698132eb341044ccee322ccf8bcf3607cde1",
  local: process.env.AR_HAND_MODEL_PATH,
});
await vendorModel({
  file: "face_landmarker.task",
  path: "face_landmarker/face_landmarker/float16/1/face_landmarker.task",
  sha256: "64184e229b263107bc2b804c6625db1341ff2bb731874b0bcc2fe6544e0bc9ff",
  local: process.env.AR_FACE_MODEL_PATH,
});
await vendorModel({
  file: "pose_landmarker_full.task",
  path: "pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
  sha256: "5134a3aad27a58b93da0088d431f366da362b44e3ccfbe3462b3827a839011b1",
  local: process.env.POSE_MODEL_PATH,
});
await vendorModel({
  file: "efficientdet_lite0.tflite",
  path: "object_detector/efficientdet_lite0/float16/1/efficientdet_lite0.tflite",
  sha256: "4b59100025bea1235a84c1038879a6cccc9f6c49f5e41144e91e74d99e780993",
});
