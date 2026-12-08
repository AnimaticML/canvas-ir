#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
codec_commit=6e63b0ae64744bee271762ed5d2e7037f314d64d
codec_path=.vendor/ml-collab-codec

if [[ ! -d "$codec_path/.git" ]]; then
  git clone --no-checkout https://github.com/AnimaticML/ml-collab-codec.git "$codec_path"
  git -C "$codec_path" checkout --detach "$codec_commit"
fi

if [[ "$(git -C "$codec_path" rev-parse HEAD)" != "$codec_commit" ]]; then
  echo "Expected Codec commit $codec_commit in $codec_path" >&2
  exit 1
fi

cd "$codec_path"
bun install --frozen-lockfile
bun run build

# Stage the published files without Codec's development dependencies.
mkdir -p dist-package
cp -R dist LICENSE README.md SPEC.md dist-package/
bun -e '
  const manifest = await Bun.file("package.json").json();
  delete manifest.devDependencies;
  delete manifest.scripts;
  await Bun.write("dist-package/package.json", JSON.stringify(manifest, null, 2) + "\n");
'
