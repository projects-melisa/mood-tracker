import { readFileSync } from "node:fs";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

// Android uses only the alpha channel of a notification badge as a mask (QA-02): a fully opaque square is a plain box in the status bar.
describe("public/icons/badge-96.png", async () => {
  const { data, info } = await sharp(readFileSync("public/icons/badge-96.png")).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (i: number) => ({ r: data[i * 4], g: data[i * 4 + 1], b: data[i * 4 + 2], a: data[i * 4 + 3] });
  const all = Array.from({ length: info.width * info.height }, (_, i) => px(i));

  it("is 96 x 96", () => {
    expect([info.width, info.height]).toEqual([96, 96]);
  });

  it("has transparent pixels around the face, and the corners are transparent", () => {
    expect(all.filter((p) => p.a === 0).length).toBeGreaterThan(info.width * info.height * 0.15);
    for (const i of [0, info.width - 1, info.width * (info.height - 1), info.width * info.height - 1]) expect(px(i).a).toBe(0);
  });

  it("the smiley is white and opaque, with the eyes and the mouth cut out (transparent)", () => {
    const solid = all.filter((p) => p.a === 255);
    expect(solid.length).toBeGreaterThan(info.width * info.height * 0.3);
    expect(solid.every((p) => p.r === 255 && p.g === 255 && p.b === 255)).toBe(true);
    const at = (x: number, y: number) => px(y * info.width + x);
    expect(at(48, 20).a).toBe(255); // forehead
    expect(at(34, 40).a).toBe(0); // left eye
    expect(at(62, 40).a).toBe(0); // right eye
    expect(at(48, 66).a).toBe(0); // mouth
  });

  it("is fully transparent or fully opaque except a thin anti-aliased edge", () => {
    const edge = all.filter((p) => p.a > 0 && p.a < 255).length;
    expect(edge).toBeLessThan(info.width * info.height * 0.12);
  });
});
