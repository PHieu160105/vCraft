import mouseWedding from '../../../public/art/dam-cuoi-chuot.jpg';
import youngScholar from '../../../public/art/muc-dong.jpg';
import prosperity from '../../../public/art/phu-quy.jpg';
import glory from '../../../public/art/vinh-hoa.jpg';
import printing from '../../../public/art/in-tranh.jpg';
import quoteMouse from '../../../public/art/quote-mouse.png';

// Fixed homepage illustrations ship with Vite, independently of catalog data/R2.
const images = Object.freeze({
  '/art/dam-cuoi-chuot.jpg': mouseWedding,
  '/art/muc-dong.jpg': youngScholar,
  '/art/phu-quy.jpg': prosperity,
  '/art/vinh-hoa.jpg': glory,
  '/art/in-tranh.jpg': printing,
  '/art/quote-mouse.png': quoteMouse,
});

export function homeImage(path) { return images[path] || path; }
