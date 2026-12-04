import { getWorkshopReferencePhoto } from '../lib/workshop-reference-photos.mjs';
import './reference-photo-credit.css';

export function ReferencePhotoCredit({ src }) {
  const photo = getWorkshopReferencePhoto(src);
  if (!photo) return null;
  return <small className="reference-photo-credit">Ảnh minh họa: <a href={photo.source} target="_blank" rel="noopener noreferrer">{photo.author} / Wikimedia Commons</a> · <a href={photo.licenseUrl} target="_blank" rel="noopener noreferrer">{photo.license}</a><span className="reference-photo-adjustment"> · Cắt khung khi hiển thị</span></small>;
}
