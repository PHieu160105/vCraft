import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowUpRight, MapPin } from 'lucide-react';
import { ArtworkCard, LoadState } from './shared';
import { getWorkshopStoryExcerpt } from './workshops/story-book.mjs';
import { WorkshopImage, WorkshopLightbox } from './workshops/profile-media';
import { ReferencePhotoCredit } from './workshops/ReferencePhotoCredit';
import { existingPrintingPhoto, getWorkshopReferencePhoto, selectHomeWorkshops, workshopReferencePhotos } from './lib/workshop-reference-photos.mjs';
import { homeImage } from './lib/home-images.mjs';
import './home.css';

const storyPhotos = [existingPrintingPhoto, workshopReferencePhotos[1], workshopReferencePhotos[2]];

export function HomeSections({ products, studios }) {
  const [photoIndex, setPhotoIndex] = useState(null);
  const featured = selectHomeWorkshops(studios.data);
  return <div className="home-content">
    <section className="section wrap home-collection">
      <div className="section-head"><div><span className="eyebrow">BỘ SƯU TẬP TUYỂN CHỌN</span><h2>Một nét tranh, <em>vạn lời kể.</em></h2></div><Link className="text-link" to="/tranh">Xem tất cả tranh <ArrowUpRight size={18}/></Link></div>
      <LoadState {...products} retry={products.reload}/>
      {products.data?.items.length > 0 && <div className="art-grid">{products.data.items.map(product => <ArtworkCard key={product._id} p={product}/>)}</div>}
      {!products.loading && !products.error && products.data?.items.length === 0 && <p className="home-empty">Bộ sưu tập đang được cập nhật.</p>}
    </section>

    <section className="story-section home-story">
      <div className="wrap story-grid">
        <figure className="home-story-figure">
          <div className="home-story-collage">{storyPhotos.map((photo, index) => <button key={photo.src} type="button" className={'home-story-photo' + (index === 0 ? ' home-story-photo--main' : '')} onClick={() => setPhotoIndex(index)} aria-label={'Xem ảnh lớn: ' + photo.alt}><WorkshopImage src={photo.src} alt={photo.alt} width={1600} height={1200} loading="lazy"/></button>)}</div>
          <figcaption className="home-story-credit">Ảnh minh họa: RG72 / Wikimedia Commons · <a href={existingPrintingPhoto.licenseUrl} target="_blank" rel="noopener noreferrer">CC BY-SA 4.0</a><span> · Cắt khung khi hiển thị</span><span className="home-story-sources">{storyPhotos.map((photo, index) => <a key={photo.src} href={photo.source} target="_blank" rel="noopener noreferrer">{['Làm tranh', 'Phơi tranh', 'Trưng bày'][index]}</a>)}</span></figcaption>
        </figure>
        <div className="story-copy"><span className="eyebrow">PHÍA SAU MỖI BỨC TRANH</span><h2>Giữ một nghề.<br/><em>Gìn một hồn quê.</em></h2><p>Tranh Đông Hồ là dòng tranh in khắc gỗ dân gian gắn với làng Đông Hồ, Bắc Ninh. Nét khắc, màu in và những câu chuyện đời thường cùng hiện diện trên từng tờ tranh.</p><p>Ghé không gian của từng xưởng, đọc câu chuyện làm nghề và theo dõi hành trình tạo nên lô tranh bạn yêu thích.</p><Link className="btn outline" to="/xuong">Khám phá các xưởng <ArrowUpRight size={18}/></Link></div>
      </div>
    </section>

    <section className="section wrap home-workshops">
      <div className="section-head"><div><span className="eyebrow">TỪ LÀNG TRANH ĐẾN BẠN</span><h2>Mỗi xưởng, <em>một câu chuyện.</em></h2></div><Link className="text-link" to="/ban-do">Mở bản đồ làng nghề <MapPin size={17}/></Link></div>
      <LoadState {...studios} retry={studios.reload}/>
      {featured.length > 0 && <div className="studio-grid">{featured.map(studio => {
        const cover = studio.images?.[0];
        const reference = getWorkshopReferencePhoto(cover);
        return <article className="home-studio" key={studio._id}>
          <Link className="studio-card" to={'/xuong/' + studio._id}>
            <div className="studio-card-image"><WorkshopImage src={cover} alt={reference?.alt || 'Ảnh hồ sơ ' + studio.name} width={1600} height={1200} loading="lazy"/><span className={'visit-tag ' + (studio.openForVisits ? '' : 'closed')}><i/>{studio.openForVisits ? 'Đón khách tham quan' : 'Hẹn trước khi đến'}</span></div>
            <div className="studio-card-body"><h3>{studio.name}</h3><p>{getWorkshopStoryExcerpt(studio.story, 180)}</p><span className="text-link">Ghé thăm xưởng <ArrowUpRight size={18}/></span></div>
          </Link>
          <ReferencePhotoCredit src={cover}/>
        </article>;
      })}</div>}
      {!studios.loading && !studios.error && studios.data && featured.length === 0 && <p className="home-empty">Hồ sơ các xưởng đang được cập nhật.</p>}
    </section>

    <section className="quote-banner wrap home-quote"><div><span className="eyebrow">CÙNG TẠO NÊN MỘT MÓN QUÀ CÓ HỒN</span><h2>Mang nét Đông Hồ<br/>vào câu chuyện của bạn.</h2><p>Quà tặng doanh nghiệp, sự kiện hay bộ sưu tập riêng.<br/>{' '}Gửi ý tưởng để các xưởng cùng chào giá và thực hiện.</p></div><Link className="btn cream" to="/workspace">Tạo yêu cầu đặt tranh <ArrowUpRight size={19}/></Link><img className="quote-mice" src={homeImage('/art/quote-mouse.png')} loading="lazy" decoding="async" alt="" aria-hidden="true"/></section>
    {photoIndex !== null && <WorkshopLightbox photos={storyPhotos.map(photo => photo.src)} initialIndex={photoIndex} title="Những nét nghề Đông Hồ" captions={storyPhotos.map(photo => photo.alt + ' · RG72 / Wikimedia Commons · CC BY-SA 4.0')} onClose={() => setPhotoIndex(null)}/>}
  </div>;
}
