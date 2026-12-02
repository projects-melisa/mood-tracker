// Renders the PWA icons from public/icons/icon.svg (full-bleed, so they also work as maskable icons).
import sharp from "sharp";
const src = "public/icons/icon.svg";
for (const [size, name] of [[192, "icon-192.png"], [512, "icon-512.png"], [180, "apple-touch-icon.png"], [96, "badge-96.png"]]) {
  await sharp(src).resize(size, size).png().toFile(`public/icons/${name}`);
}
console.log("icons written");
