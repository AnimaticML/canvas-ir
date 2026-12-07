# Open a World interview in Shell

[Canvas IR #31](https://github.com/AnimaticML/canvas-ir/issues/31) prepares the provider for [Shell #171](https://github.com/AnimaticML/ml-collab-shell/issues/171). The small package uses the tracked [interview](../packages/world-document/fixtures/interview.world) and one authored action. Moving the table along its local X axis also moves its two nested people in the preview. The action calls the existing `moveEntity` operation and sends a Codec request through the Shell SDK. The renderer shows the accepted position after an applied receipt. View and history placements expose no move control.

## Build the provider probe

Use a committed Canvas IR checkout, Bun 1.4.4 and Shell SDK/host [`84689be`](https://github.com/AnimaticML/ml-collab-shell/commit/84689be16c8aafbc5b9e60b6cf27c11924af4845). Install Shell's pinned dependencies in that separate checkout and build its local Workerd pilot. The World fixture opens with Canvas IR's Codec `62c1eb2`. The isolated browser bundle uses the same Codec `353946e` as Shell's host and SDK.

```sh
bun run bootstrap:codec
bun install --frozen-lockfile
bun packages/world-document/example/world-shell-build.ts "$SHELL_CHECKOUT" http://127.0.0.1:4296
```

The provider writes `local-artifacts/shell-world/release-1.0.0.json` and `release-1.0.1.json`. Each descriptor contains the Canvas IR commit, the seed, the declarative World schema, the entry and a manifest with immutable HTML, JavaScript and CSS digests. Version `1.0.1` changes the entry marker while keeping the same schema, seed and renderer logic. The build prints the byte count and digests for the exact output. At the local origin above the measured releases were 188,488 bytes each, below Shell's 786,432-byte limit. The schema SHA-256 was `f208c5005d62e53dfd2ebd265e1069df171c2171f6438a54cbde9c0342840470` and the shared seed SHA-256 was `f8b7f78c49c853a252ba500116e8592a137b9543a240522b64f1e4fae7ddfd0d`. The manifest digests were `344c2215c2d86a4abe008442c90b188bd6eaa8dcdbd00e7d1309153ea54149cc` and `97da9a8e96af3bf3008fa0140dcbb8e7b38870e7c501865e5b9f934db2409af8`.

## Exercise one ordinary Materials document

1. Register `1.0.0` using the local pilot operator session and activate `runtime-world-interview/1.0.0`. Create **World interview** from Materials. Enter `0.5`, move the table, then repeat with `0.75`. Reopen the same address and read `0.75`.
2. Share the scene as View with a second test account. Open the same address there. Check the preview and absence of edit controls. Verify that access to a separately retained private file is denied, and revoke the scene grant to close the read-only placement.
3. Register and activate `1.0.1` using the same local Shell deployment. Confirm its version on the isolated entry and the saved `0.75` on the same document address. Open history revision 1, which shows `0.5` in a read-only placement. Roll back to `1.0.0` and reopen the current scene. The saved position remains `0.75`. [Shell operator guide](https://github.com/AnimaticML/ml-collab-shell/blob/84689be16c8aafbc5b9e60b6cf27c11924af4845/docs/runtime-format-pilot.md)

The local Workerd and Chromium run confirmed both applied edits and the cold reopen. The second account saw the saved scene until its View grant was revoked. A separate retained ZIP returned HTTP `200` for its owner and `400` with `wrongDocument` when requested for the viewed scene. The preview made no `.glb` requests. The compatible release and rollback kept the document address and position, and revision 1 reopened at `0.5` with editing disabled.

## Provider and host boundaries

The canonical file identity is `canvas-ir.world@1`. The local Shell pilot requires a `runtime-…` type and the same identifier on the descriptor's schema. It rejects the canonical identifier. The probe uses `runtime-world-interview` and creates a separate local Shell resource from the original World root. World entity, view, camera and resource IDs remain in that root. The projection draws simple shapes from the saved positions and retains unsupported parameters and resource references in the document. It runs no simulations and makes no asset requests. A later renderer needs a host-authorized retained-resource contract before resolving those references.

The generic registry verifies the schema and asset bytes. Its verifier accepts a camera whose target points at `not-present` because the target is a valid string. `openWorldJson` rejects the same candidate under the canonical schema and World placement rules. Adoption of the real World type therefore needs an approved association with `canvas-ir.world@1` and trusted execution of `validateWorldCandidate` at host admission and write time. Renderer validation protects the probe view. Shell retains authorization, canonical storage and acceptance of Codec changes. The actual published integration waits for [Shell #207](https://github.com/AnimaticML/ml-collab-shell/issues/207) and [#211](https://github.com/AnimaticML/ml-collab-shell/issues/211).
