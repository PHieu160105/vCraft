// An image-based illustration of cumulative ink passes. This does not infer
// actual woodblocks, pigment recipes, or the workshop's production sequence.
export const PRINT_INKS = [
  { id: 'paper', name: 'Nền giấy', color: '#e9dfc7', note: 'Một nền giấy chờ nét in đầu tiên.' },
  { id: 'yellow', name: 'Sắc vàng', color: '#cba34f', note: 'Những mảng vàng và nâu ấm bắt đầu hiện lên.' },
  { id: 'red', name: 'Sắc đỏ', color: '#aa4935', note: 'Thêm những khoảng đỏ, hồng và sắc đất.' },
  { id: 'green', name: 'Sắc xanh', color: '#486d54', note: 'Các mảng xanh nối vào bố cục của bức tranh.' },
  { id: 'ink', name: 'Nét mực', color: '#302f28', note: 'Những nét đậm và chi tiết cuối cùng khép lại bản in.' },
];

export function separatePrintPixels(data, width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width <= 0 || height <= 0 || data.length !== width * height * 4) throw new Error('Invalid image dimensions');
  let r = 0, g = 0, b = 0, samples = 0;
  for (let i = 0; i < data.length; i += 16) {
    const max = Math.max(data[i], data[i + 1], data[i + 2]), min = Math.min(data[i], data[i + 1], data[i + 2]);
    if (data[i + 3] > 240 && min > 180 && max - min < 48) { r += data[i]; g += data[i + 1]; b += data[i + 2]; samples++; }
  }
  const paper = samples ? [r, g, b].map(value => Math.round(value / samples)) : [239, 228, 204];
  const assignment = new Uint8Array(width * height), counts = [0, 0, 0, 0, 0];
  for (let pixel = 0, i = 0; pixel < assignment.length; pixel++, i += 4) {
    if (!data[i + 3]) continue;
    const red = data[i], green = data[i + 1], blue = data[i + 2];
    const max = Math.max(red, green, blue), min = Math.min(red, green, blue), chroma = max - min;
    const luminance = red * .2126 + green * .7152 + blue * .0722;
    const paperDistance = (red - paper[0]) ** 2 + (green - paper[1]) ** 2 + (blue - paper[2]) ** 2;
    let layer;
    if ((luminance > 168 && chroma < 38) || (luminance > 145 && paperDistance < 38 ** 2)) layer = 0;
    else if (max < 62 || chroma < 18 || luminance < 88 && chroma < 46) layer = 4;
    else {
      let hue = chroma === 0 ? 0 : max === red ? (green - blue) / chroma : max === green ? (blue - red) / chroma + 2 : (red - green) / chroma + 4;
      hue = (hue * 60 + 360) % 360;
      layer = hue >= 32 && hue < 90 ? 1 : hue >= 90 && hue < 285 ? 3 : 2;
    }
    assignment[pixel] = layer; counts[layer]++;
  }
  const stages = PRINT_INKS.map((ink, index) => ({ ...ink, layer: index, pixels: counts[index] })).filter((stage, index) => index === 0 || counts[index] > 0);
  return { paper, assignment, counts, stages };
}

export function inkPassOpacity(progress, pass, total) {
  if (pass === 0) return 1;
  return Math.max(0, Math.min(1, progress / 100 * (total - 1) - (pass - 1)));
}
