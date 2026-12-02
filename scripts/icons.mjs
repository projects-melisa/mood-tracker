// Renders the PWA icons from public/icons/icon.svg (full-bleed, so they also work as maskable icons).
import sharp from "sharp";
const src = "public/icons/icon.svg";
for (const [size, name] of [[192, "icon-192.png"], [512, "icon-512.png"], [180, "apple-touch-icon.png"]]) {
  await sharp(src).resize(size, size).png().toFile(`public/icons/${name}`);
}

// Android uses only the alpha channel of a notification badge as a mask: a white smiley on a transparent background,
// with the eyes and the mouth cut out, so the status bar shows a smiley and not a plain box.
const badge = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <mask id="face">
    <rect width="512" height="512" fill="#fff"/>
    <g transform="translate(256 256) scale(1.4667) translate(-256 -256)">
      <path d="M190 290 q66 60 132 0" fill="none" stroke="#000" stroke-width="26" stroke-linecap="round"/>
      <circle cx="205" cy="225" r="18" fill="#000"/>
      <circle cx="307" cy="225" r="18" fill="#000"/>
    </g>
  </mask>
  <circle cx="256" cy="256" r="220" fill="#fff" mask="url(#face)"/>
</svg>`;
await sharp(Buffer.from(badge)).resize(96, 96).png().toFile("public/icons/badge-96.png");
console.log("icons written");
