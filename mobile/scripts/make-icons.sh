#!/usr/bin/env bash
# App icons for Android and iOS from Panda's desktop icon (build/icon.png), on cream paper.
# Needs ImageMagick. Run from mobile/ after `npx cap add`.
set -euo pipefail
SRC=../build/icon.png
BG='#fbf6f0'
RES=android/app/src/main/res
for d in mdpi:48:108 hdpi:72:162 xhdpi:96:216 xxhdpi:144:324 xxxhdpi:192:432; do
  IFS=: read -r name legacy fg <<<"$d"
  inner=$((legacy * 80 / 100))
  convert -size ${legacy}x${legacy} xc:"$BG" \( "$SRC" -resize ${inner}x${inner} \) -gravity center -composite "$RES/mipmap-$name/ic_launcher.png"
  convert -size ${legacy}x${legacy} xc:none -fill "$BG" -draw "circle $((legacy/2)),$((legacy/2)) $((legacy/2)),0" \( "$SRC" -resize ${inner}x${inner} \) -gravity center -composite "$RES/mipmap-$name/ic_launcher_round.png"
  # adaptive foreground: art inside the 66% safe zone
  safe=$((fg * 60 / 100))
  convert -size ${fg}x${fg} xc:none \( "$SRC" -resize ${safe}x${safe} \) -gravity center -composite "$RES/mipmap-$name/ic_launcher_foreground.png"
done
sed -i "s/#FFFFFF/#FBF6F0/" "$RES/values/ic_launcher_background.xml"
convert -size 1024x1024 xc:"$BG" \( "$SRC" -resize 820x820 \) -gravity center -composite -alpha off ios/App/App/Assets.xcassets/AppIcon.appiconset/AppIcon-512@2x.png
echo icons done
