import photos from './workshop-reference-photos.json' with { type: 'json' };

export const workshopReferencePhotos = photos;
export const existingPrintingPhoto = {
  src: '/art/in-tranh.jpg',
  alt: 'Một công đoạn làm tranh tại làng Đông Hồ, ảnh tư liệu minh họa',
  source: 'https://commons.wikimedia.org/wiki/File:Kreado_de_pentra%C4%B5o_en_vila%C4%9Do_%C4%90%C3%B4ng_H%E1%BB%93_01.jpg',
  author: 'RG72',
  license: 'CC BY-SA 4.0',
  licenseUrl: 'https://creativecommons.org/licenses/by-sa/4.0/',
};

export function getWorkshopReferencePhoto(src) {
  return src === existingPrintingPhoto.src ? existingPrintingPhoto : photos.find(photo => photo.src === src);
}

export function selectHomeWorkshops(workshops = []) {
  const available = Array.isArray(workshops) ? workshops : [];
  return photos.map(photo => available.find(studio => studio.name === photo.workshopName && studio.approved !== false)).filter(Boolean);
}
