import mouseWedding from '../assets/home/dam-cuoi-chuot.webp';
import youngScholar from '../assets/home/muc-dong.webp';
import prosperity from '../assets/home/phu-quy.webp';
import glory from '../assets/home/vinh-hoa.webp';
import printing from '../assets/home/in-tranh.webp';
import quoteMouse from '../assets/home/quote-mouse.webp';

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
