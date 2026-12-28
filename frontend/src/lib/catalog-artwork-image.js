import artworkImages from './catalog-artwork-images.json';

export function catalogArtworkImage(source) {
  return Object.hasOwn(artworkImages, source) ? artworkImages[source] : source;
}
