# Small copies of the screenshots go in the log, so they can be read without downloading anything.
find "$OUT" ~/.maestro/tests -name '*.png' 2>/dev/null | sort | while read -r F; do
  if [ "$P" = ios ]; then sips -s format jpeg -s formatOptions 45 -Z 760 "$F" --out s.jpg >/dev/null; else python3 -c "import sys;from PIL import Image;i=Image.open(sys.argv[1]).convert('RGB');i.thumbnail((760,760));i.save('s.jpg',quality=45)" "$F"; fi
  echo "SHOT-START $(basename "$F")"; base64 < s.jpg | tr -d '\n' | fold -w 900; echo; echo SHOT-END
done
