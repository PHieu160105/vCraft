import {TraceLanding} from './TraceLanding';
import {getWorkshopStoryExcerpt} from './workshops/story-book.mjs';
import React,{useState,useEffect} from 'react';
import {Link,useParams,useNavigate,useSearchParams,useLocation} from 'react-router-dom';
import {ArrowUpRight,ArrowRight,Search,MapPin,Clock,Check,ShieldCheck,Layers,ChevronRight,QrCode,Download,SlidersHorizontal,ShoppingCart,Minus,Plus,X} from 'lucide-react';

import {api,useApp,useCart,useLoad,LoadState,Empty,ArtworkCard,PageTitle,Pagination} from './shared';
import {CATEGORIES,money,date,buildCatalogQuery} from './lib/catalog';
const HERO_ARTS=[{src:'/art/dam-cuoi-chuot.jpg',title:'\u0110\u00e1m c\u01b0\u1edbi chu\u1ed9t',subtitle:'Tranh d\u00e2n gian \u0110\u00f4ng H\u1ed3 \u00b7 In kh\u1eafc g\u1ed7',alt:'Tranh d\u00e2n gian \u0110\u00f4ng H\u1ed3 \u0110\u00e1m c\u01b0\u1edbi chu\u1ed9t'},{src:'/art/muc-dong.jpg',title:'M\u1ee5c \u0111\u1ed3ng \u0111\u1ecdc s\u00e1ch',subtitle:'Tranh d\u00e2n gian \u0110\u00f4ng H\u1ed3 \u00b7 Sinh ho\u1ea1t',alt:'Tranh \u0110\u00f4ng H\u1ed3 M\u1ee5c \u0111\u1ed3ng \u0111\u1ecdc s\u00e1ch'},{src:'/art/phu-quy.jpg',title:'Ph\u00fa qu\u00fd',subtitle:'Tranh d\u00e2n gian \u0110\u00f4ng H\u1ed3 \u00b7 Ch\u00fac t\u1ee5ng',alt:'Tranh \u0110\u00f4ng H\u1ed3 Ph\u00fa qu\u00fd'},{src:'/art/vinh-hoa.jpg',title:'Vinh hoa',subtitle:'Tranh d\u00e2n gian \u0110\u00f4ng H\u1ed3 \u00b7 Ch\u00fac t\u1ee5ng',alt:'Tranh \u0110\u00f4ng H\u1ed3 Vinh hoa'}];
export function Home(){const products=useLoad('/products?limit=4'),studios=useLoad('/workshops');const [heroIndex,setHeroIndex]=useState(0);useEffect(()=>{const id=window.setInterval(()=>setHeroIndex(i=>(i+1)%HERO_ARTS.length),6500);return ()=>window.clearInterval(id)},[]);const heroArt=HERO_ARTS[heroIndex];return <div className="home-scroll"><div className="home-screen home-intro"><section className="hero wrap"><div className="hero-copy"><span className="eyebrow"><span className="tiny-line"/> TINH HOA TRANH DÂN GIAN VIỆT</span><h1>Sắc mộc.<br/>Hồn quê.<br/><em>Nét Đông Hồ.</em></h1><p>Từ ván khắc gỗ đến nền giấy điệp,<br/>mỗi bức tranh là một câu chuyện được trao truyền.</p><div className="hero-actions"><Link className="btn" to="/tranh">Khám phá bộ sưu tập <ArrowUpRight size={18}/></Link><Link className="text-link" to="/xuong">Gặp người giữ nghề <ArrowRight size={17}/></Link></div><div className="hero-note"><span>01 /</span><div>ĐƯỢC IN BẰNG TAY.<br/>ĐƯỢC KỂ BẰNG CẢ TẤM LÒNG.</div></div></div><div className="hero-visual"><div className="hero-orbit"/><div className={'art-frame'+(/muc-dong|phu-quy|vinh-hoa/.test(heroArt.src)?' portrait':'')}><img key={heroArt.src} src={heroArt.src} alt={heroArt.alt}/><span className="red-seal">NÉT<br/>VIỆT</span></div><div className="hero-caption"><span>{heroArt.title}<small>{heroArt.subtitle}</small></span><span className="caption-number">東湖</span></div><div className="hero-slides" aria-label="Chọn tranh nổi bật">{HERO_ARTS.map((art,index)=><button key={art.src} type="button" aria-label={`Xem ${art.title}`} className={index===heroIndex?'active':''} onClick={()=>setHeroIndex(index)} />)}</div></div></section><div className="values-strip"><div className="wrap"><span><Layers size={20}/> Nghệ thuật in khắc gỗ</span><span><ShieldCheck size={20}/> Xưởng được BQL kiểm duyệt</span><span><QrCode size={20}/> Truy xuất từng lô tranh</span><span><MapPin size={20}/> Kết nối làng nghề</span></div></div></div><section className="section wrap home-screen"><div className="section-head"><div><span className="eyebrow">BỘ SƯU TẬP TUYỂN CHỌN</span><h2>Một nét tranh, <em>vạn lời kể.</em></h2></div><Link className="text-link" to="/tranh">Xem tất cả tranh <ArrowUpRight size={18}/></Link></div><LoadState {...products} retry={products.reload}/>{products.data&&<div className="art-grid">{products.data.items.map(p=><ArtworkCard key={p._id} p={p}/>)}</div>}</section><section className="story-section home-screen"><div className="wrap story-grid"><div className="story-photo"><img src="/art/in-tranh.jpg" loading="lazy" alt="Quy trình in tranh Đông Hồ thủ công"/><span>ĐÔI BÀN TAY LƯU GIỮ KÝ ỨC</span></div><div className="story-copy"><span className="eyebrow">PHÍA SAU MỖI BỨC TRANH</span><h2>Giữ một nghề.<br/><em>Gìn một hồn quê.</em></h2><p>Tranh Đông Hồ là dòng tranh in khắc gỗ dân gian gắn với làng Đông Hồ, Bắc Ninh. Nét khắc, màu in và những câu chuyện đời thường cùng hiện diện trên từng tờ tranh.</p><p>Ghé không gian của từng xưởng, đọc câu chuyện làm nghề và theo dõi hành trình tạo nên lô tranh bạn yêu thích.</p><Link className="btn outline" to="/xuong">Khám phá các xưởng <ArrowUpRight size={18}/></Link><small className="photo-credit">Ảnh minh họa quy trình: RG72 / Wikimedia Commons · CC BY-SA 4.0</small></div></div></section><section className="section wrap home-screen"><div className="section-head"><div><span className="eyebrow">TỪ LÀNG TRANH ĐẾN BẠN</span><h2>Mỗi xưởng, <em>một câu chuyện.</em></h2></div><Link className="text-link" to="/ban-do">Mở bản đồ làng nghề <ArrowUpRight size={18}/></Link></div>{studios.data&&<div className="studio-grid">{studios.data.slice(0,3).map((s,i)=><StudioCard key={s._id} s={s} index={i}/>)}</div>}</section><div className="home-screen home-quote"><section className="quote-banner wrap"><div><span className="eyebrow">CÙNG TẠO NÊN MỘT MÓN QUÀ CÓ HỒN</span><h2>Mang nét Đông Hồ<br/>vào câu chuyện của bạn.</h2><p>Quà tặng doanh nghiệp, sự kiện hay bộ sưu tập riêng.<br/>Gửi ý tưởng để các xưởng cùng chào giá và thực hiện.</p></div><Link className="btn cream" to="/workspace">Tạo yêu cầu đặt tranh <ArrowUpRight size={19}/></Link><img className="quote-mice" src="/art/quote-mouse.png" alt="" aria-hidden="true" /></section></div></div>;}
export function Catalog(){
  const [params,setParams]=useSearchParams();
  const category=params.get('category')||'',workshop=params.get('workshop')||'',type=params.get('type')||'',search=params.get('search')||'',page=Number(params.get('page')||1);
  const [searchText,setSearchText]=useState(search);
  const [searchOpen,setSearchOpen]=useState(Boolean(search));
  const studios=useLoad('/workshops');
  const query=new URLSearchParams({page:String(page),limit:'12',...(category?{category}:{}),...(workshop?{workshopId:workshop}:{}),...(type?{type}:{}),...(search?{search}:{})});
  const state=useLoad('/products?'+query);
  useEffect(()=>{setSearchText(search);if(search)setSearchOpen(true);},[search]);
  const update=(key,value)=>{const next=new URLSearchParams(params);next.delete('page');value?next.set(key,value):next.delete(key);setParams(next);};
  return (
    <section className="wrap page catalog-page">
      <div className="catalog-head-strip">
        <div className="catalog-head-left">
          <span className="eyebrow"><span className="tiny-line"/> TRIỂN LÃM SỐ LÀNG NGHỀ</span>
          <h1>Bộ sưu tập <em>Đông Hồ.</em></h1>
        </div>
        {!state.loading&&state.data&&(
          <div className="catalog-count" aria-label={`Tổng ${state.data.total} tác phẩm`}>
            <strong>{state.data.total}</strong>
            <span>tác phẩm</span>
          </div>
        )}
      </div>

      <div className="catalog-filter-bar" role="region" aria-label="Bộ lọc bộ sưu tập">
        <div className="catalog-cat-group" role="tablist" aria-label="Lọc theo dòng tranh">
          {['',...CATEGORIES].map(c=>(
            <button
              key={c}
              type="button"
              role="tab"
              aria-selected={category===c}
              className={'catalog-cat-btn'+(category===c?' selected':'')}
              onClick={()=>update('category',c)}
            >
              {c||'Tất cả tranh'}
            </button>
          ))}
        </div>

        <div className="catalog-controls-group">
          <div className="catalog-type-segment" role="group" aria-label="Loại tranh">
            <button type="button" className={!type?'selected':''} onClick={()=>update('type','')}>Tất cả</button>
            <button type="button" className={type==='general'?'selected':''} onClick={()=>update('type','general')}>Di sản</button>
            <button type="button" className={type==='custom'?'selected':''} onClick={()=>update('type','custom')}>Độc bản</button>
          </div>

          <select
            className="catalog-studio-select"
            aria-label="Lọc theo xưởng"
            value={workshop}
            onChange={e=>update('workshop',e.target.value)}
          >
            <option value="">Tất cả xưởng</option>
            {studios.data?.map(s=><option value={s._id} key={s._id}>{s.name}</option>)}
          </select>

          {searchOpen?(
            <form
              className="catalog-inline-search"
              onSubmit={e=>{e.preventDefault();update('search',searchText.trim());}}
            >
              <Search size={15}/>
              <input
                autoFocus
                aria-label="Tìm tên tranh"
                placeholder="Tìm tích cổ, tên tranh…"
                value={searchText}
                onChange={e=>setSearchText(e.target.value)}
              />
              <button
                type="button"
                className="catalog-search-clear"
                aria-label="Đóng tìm kiếm"
                onClick={()=>{setSearchText('');if(search)update('search','');setSearchOpen(false);}}
              >
                <X size={14}/>
              </button>
            </form>
          ):(
            <button
              type="button"
              className="catalog-search-toggle"
              aria-label="Tìm tên tranh"
              title="Tìm tên tranh"
              onClick={()=>setSearchOpen(true)}
            >
              <Search size={16}/>
              <span>Tìm</span>
            </button>
          )}
        </div>
      </div>

      <LoadState {...state} retry={state.reload}/>
      {!state.loading&&state.data&&(
        <>
          {state.data.items.length?(
            <div className="art-grid">{state.data.items.map(p=><ArtworkCard key={p._id} p={p}/>)}</div>
          ):(
            <Empty title="Chưa tìm thấy bức tranh phù hợp"><p>Thử một từ khóa hoặc phân loại khác.</p></Empty>
          )}
          {state.data.pages>1&&(
            <Pagination
              page={page}
              pages={state.data.pages}
              onPageChange={p=>{const n=new URLSearchParams(params);n.set('page',String(p));setParams(n);window.scrollTo({top:0,behavior:'smooth'});}}
              total={state.data.total}
            />
          )}
        </>
      )}
    </section>
  );
}
export function Product(){const {id}=useParams(),state=useLoad('/products/'+id),[selected,setSelected]=useState(0);const {addToCart,openCart}=useCart();const [quantity,setQuantity]=useState(10);const [adding,setAdding]=useState(false);const p=state.data;const [imagePortrait,setImagePortrait]=useState(false);return <section className="wrap page"><Link className="back-link" to="/tranh">Bộ sưu tập</Link><LoadState {...state} retry={state.reload}/>{p&&<><div className="product-detail"><div><div className={'detail-image'+(imagePortrait?' portrait':'')}><img src={p.images[selected]||p.images[0]} alt={p.name} onLoad={e=>setImagePortrait(e.currentTarget.naturalHeight>e.currentTarget.naturalWidth)}/></div>{p.images?.length>1&&<div className="thumbnails">{p.images.map((src,i)=><button className={selected===i?'selected':''} key={src+i} onClick={()=>setSelected(i)} aria-label={'Xem ảnh '+(i+1)}><img src={src} alt=""/></button>)}</div>}</div><div className="product-copy"><span className="eyebrow">TRANH ĐÔNG HỒ / {p.category.toUpperCase()}{p.type==='custom'?' · ĐỘC BẢN':' · DI SẢN LÀNG'}</span><h1>{p.name}</h1>{p.workshop?<Link to={'/xuong/'+p.workshop._id} className="studio-byline"><ShieldCheck size={18}/>{p.workshop.name}</Link>:<div className="studio-byline heritage-byline"><ShieldCheck size={18}/><span>Di sản văn hóa dân gian Đông Hồ</span></div>}{p.type==='custom'&&<div className="custom-copyright-pill"><ShieldCheck size={15}/><span>Tranh độc bản xưởng {p.workshop?.name||'chủ quản'} · Độc quyền chế tác, không ủy quyền xưởng khác</span></div>}{p.price?<div className="product-price">{money(p.price)}<small> / bản · độc bản xưởng</small></div>:<div className="product-price-note"><ShieldCheck size={16}/><span>{p.workshopProducts?.length?'Giá in tùy theo từng xưởng · Xem bảng giá bên dưới':'Chưa có xưởng niêm yết · Nhận đặt làm theo yêu cầu'}</span></div>}<p className="prose">{p.description}</p><dl><div><dt>Kích thước</dt><dd>{p.dimensions}</dd></div><div><dt>Chất liệu</dt><dd>{p.material}</dd></div><div><dt>Kỹ thuật</dt><dd>In khắc gỗ thủ công</dd></div></dl><div className="product-order-box"><div className="product-qty-row"><span className="qty-label">Số lượng đặt in:</span><div className="cart-counter"><button type="button" disabled={quantity<=1} onClick={()=>setQuantity(Math.max(1,quantity-1))}><Minus size={14}/></button><input type="number" min={1} max={1000000} value={quantity} onChange={e=>setQuantity(Math.max(1,parseInt(e.target.value)||1))}/><button type="button" onClick={()=>setQuantity(quantity+1)}><Plus size={14}/></button></div><span className="qty-unit">bản</span></div><div className="product-actions-row"><button type="button" className="btn outline" disabled={adding} onClick={async()=>{setAdding(true);try{await addToCart(p._id,quantity);}finally{setAdding(false);}}}><ShoppingCart size={17}/><span>{adding?'Đang thêm…':'+ Thêm vào giỏ'}</span></button><button type="button" className="btn" disabled={adding} onClick={async()=>{setAdding(true);try{const res=await addToCart(p._id,quantity);if(res)openCart();}finally{setAdding(false);}}}><span>Đặt in lô tác phẩm này ngay</span></button></div></div>{p.workshop&&<p className="muted"><ShieldCheck size={15}/> Xưởng đã được ban quản lý duyệt trên hệ thống.</p>}</div></div>{p.story&&<section className="artwork-story-card artwork-story-spread" aria-label="Câu chuyện phía sau nét tranh"><aside className="story-aside"><div className="story-aside-top"><span className="eyebrow"><span className="tiny-line"/> TÍCH CỔ &amp; Ý NGHĨA DÂN GIAN</span><h2>Câu chuyện phía sau<br/><em>nét tranh.</em></h2>{p.description&&<blockquote className="story-pullquote">“{p.description}”</blockquote>}</div><div className="story-ornament" aria-hidden="true"><svg className="story-lotus-svg" viewBox="0 0 220 68" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M12 46H74M146 46H208" stroke="#cbb998" strokeWidth="1"/><path d="M110 10C102 22 98 33 110 46C122 33 118 22 110 10Z" stroke="#923c2e" strokeWidth="1.25" fill="rgba(146,60,46,0.08)"/><path d="M110 46C95 39 87 28 89 19C98 22 105 32 110 46Z" stroke="#923c2e" strokeWidth="1.15" fill="rgba(146,60,46,0.05)"/><path d="M110 46C125 39 133 28 131 19C122 22 115 32 110 46Z" stroke="#923c2e" strokeWidth="1.15" fill="rgba(146,60,46,0.05)"/><path d="M110 46C92 47 79 41 74 34C85 33 98 38 110 46Z" stroke="#b69d74" strokeWidth="1.1"/><path d="M110 46C128 47 141 41 146 34C135 33 122 38 110 46Z" stroke="#b69d74" strokeWidth="1.1"/><circle cx="110" cy="54" r="2.2" fill="#923c2e"/></svg></div></aside><div className="story-body">{p.story.split(/\n\n+/).filter(Boolean).map((para,i)=><p key={i}>{para}</p>)}<div className="story-colophon" aria-hidden="true"><span/><i>❖</i><span/></div></div></section>}{p.type!=='custom'&&p.workshopProducts&&p.workshopProducts.length>0&&<section className="section workshop-listings-section"><div className="section-head"><div><span className="eyebrow">BẢN IN TẠI CÁC XƯỞNG</span><h2>Các xưởng <em>nhận in tác phẩm này.</em></h2></div></div><div className="workshop-listing-grid">{p.workshopProducts.map(wp=><div className="workshop-listing-card" key={wp._id}><div className="listing-visual"><img src={wp.images?.[0]||p.images?.[0]} alt={wp.workshop?.name||''}/></div><div className="listing-body"><div className="listing-header"><div><h3>{wp.workshop?.name}</h3>{wp.workshop?.address&&<span className="listing-address"><MapPin size={14}/> {wp.workshop?.address}</span>}</div><div className="listing-price">{money(wp.price)}<small>/ bản</small></div></div>{wp.description&&<p className="listing-desc">{wp.description}</p>}<div className="listing-actions">{wp.workshop?._id&&<Link to={'/xuong/'+wp.workshop._id} className="btn outline sm">Xem hồ sơ xưởng</Link>}<Link to="/workspace" className="btn sm">Đặt in tranh</Link></div></div></div>)}</div></section>}</>}</section>;}
function StudioCard({s}){return <Link className="studio-card" to={'/xuong/'+s._id}><div className="studio-card-image"><img src={s.images?.[0]||'/art/in-tranh.jpg'} alt={'Ảnh hồ sơ '+s.name} loading="lazy"/><span className={'visit-tag '+(s.openForVisits?'':'closed')}><i/>{s.openForVisits?'Đón khách tham quan':'Hẹn trước khi đến'}</span></div><div className="studio-card-body"><span className="eyebrow">HỒ SƠ XƯỞNG</span><h3>{s.name}</h3><p>{getWorkshopStoryExcerpt(s.story,115)}</p><span className="text-link">Ghé thăm xưởng <ArrowUpRight size={18}/></span></div></Link>;}
export function Workshops(){const state=useLoad('/workshops');return <section className="wrap page"><PageTitle eyebrow="NHỮNG NGƯỜI GIỮ NGHỀ" title="Nghệ nhân & không gian xưởng" action={<Link to="/ban-do" className="btn outline"><MapPin size={18}/> Xem bản đồ</Link>}>Những câu chuyện gia đình, những bàn tay và tình yêu dành cho tranh dân gian.</PageTitle><LoadState {...state}/>{state.data&&<div className="studio-grid">{state.data.map((s,i)=><StudioCard key={s._id} s={s} index={i}/>)}</div>}</section>;}
export { WorkshopProfile as Workshop } from './WorkshopProfile';
export {VillageMap} from './VillageMap';
export function Trace(){const {id}=useParams(),state=useLoad('/trace/'+id);return <TraceLanding batch={state.data} batchId={id} loading={state.loading} error={state.error} onRetry={state.reload}/>;}
export function News(){const state=useLoad('/news'),[active,setActive]=useState(null);return <section className="wrap page"><PageTitle eyebrow="NHỊP SỐNG LÀNG NGHỀ" title="Chuyện làng, chuyện nghề.">Thông báo, lịch hẹn và những câu chuyện kết nối cộng đồng.</PageTitle><LoadState {...state}/>{state.data?.length===0&&<Empty title="Chưa có tin mới"/>}<div className="news-grid">{state.data?.map(n=><article className="news-card" key={n._id}>{n.image&&<img src={n.image} alt={n.title} loading="lazy"/>}<div><span className="eyebrow">{n.category} · {date(n.createdAt)}</span><h2>{n.title}</h2><p className="prose">{n.body ? (active===n._id?n.body:n.body.slice(0,160)+(n.body.length>160?'…':'')) : ''}</p><button className="text-link" onClick={()=>setActive(active===n._id?null:n._id)}>{active===n._id?'Thu gọn':'Đọc câu chuyện'} <ArrowUpRight size={17}/></button></div></article>)}</div></section>;}
const OAUTH_ERRORS={
  account_locked:'Tài khoản của bạn hiện đang bị khóa. Vui lòng liên hệ Ban quản lý.',
  oauth_denied:'Bạn đã hủy đăng nhập bằng Google.',
  oauth_expired:'Phiên xác thực Google đã hết hạn. Vui lòng thử lại.',
  oauth_invalid_state:'Phiên xác thực Google không hợp lệ. Vui lòng thử lại.',
  oauth_unverified_email:'Email Google của bạn chưa được xác minh.',
  oauth_failed:'Không thể đăng nhập bằng Google lúc này. Vui lòng thử lại.',
};
export function AuthCallback(){
  const {user,loading,notify}=useApp(),navigate=useNavigate();
  useEffect(()=>{
    if(loading)return;
    if(user){
      notify('Đăng nhập bằng Google thành công');
      navigate('/',{replace:true});
    }else{
      navigate('/dang-nhap?oauthError=oauth_failed',{replace:true});
    }
  },[loading,user,navigate]);
  return <section className="wrap page"><LoadState loading/></section>;
}
export function Login({initialRegister=false}){
  const {user,login}=useApp(),navigate=useNavigate(),location=useLocation(),[searchParams]=useSearchParams();
  const isReg=initialRegister||location.pathname==='/dang-ky'||searchParams.get('mode')==='register';
  const oauthErrKey=searchParams.get('oauthError');
  const [register,setRegister]=useState(isReg),[error,setError]=useState(oauthErrKey?(OAUTH_ERRORS[oauthErrKey]||OAUTH_ERRORS.oauth_failed):''),[busy,setBusy]=useState(false),[googleReady,setGoogleReady]=useState(true);
  useEffect(()=>{if(user)navigate('/',{replace:true});},[user]);
  useEffect(()=>{setRegister(initialRegister||location.pathname==='/dang-ky'||searchParams.get('mode')==='register');},[location.pathname,searchParams,initialRegister]);
  useEffect(()=>{if(oauthErrKey)setError(OAUTH_ERRORS[oauthErrKey]||OAUTH_ERRORS.oauth_failed);},[oauthErrKey]);
  useEffect(()=>{api('/auth/providers').then(p=>setGoogleReady(Boolean(p?.google))).catch(()=>setGoogleReady(false));},[]);
  async function submit(e){e.preventDefault();const data=Object.fromEntries(new FormData(e.target));setBusy(true);setError('');try{login(await api('/auth/'+(register?'register':'login'),{method:'POST',body:data}));navigate('/',{replace:true});}catch(e){setError(e.message);}finally{setBusy(false);}}
  function handleGoogleLogin(){
    if(!googleReady){setError('Tính năng đăng nhập Google chưa được cấu hình (GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET trong .env).');return;}
    window.location.href='/api/v1/auth/google';
  }
  return <section className="auth-layout wrap"><div className="auth-art"><img src="/art/lon-am-duong.jpg" alt="Tranh Lợn âm dương"/><span>MỘT TÀI KHOẢN.<br/>NHIỀU CÂU CHUYỆN ĐỂ KẾT NỐI.</span></div><div className="auth-form"><span className="eyebrow">CHÀO MỪNG ĐẾN VCRAFT</span><h1>{register?'Bắt đầu kết nối.':'Mừng bạn trở lại.'}</h1><p>{register?'Tạo tài khoản khách hàng để gửi yêu cầu đặt tranh.':'Đăng nhập để tiếp tục câu chuyện của bạn.'}</p><form onSubmit={submit}>{register&&<label>Họ và tên<input name="name" required maxLength={100} autoComplete="name" placeholder="Nguyễn Văn A"/></label>}<label>Email<input name="email" type="email" required autoComplete="email" placeholder="ban@vi-du.vn"/></label><label>Mật khẩu<input name="password" type="password" required minLength={register?10:1} maxLength={72} autoComplete={register?'new-password':'current-password'} placeholder={register?'Tối thiểu 10 ký tự':'Nhập mật khẩu'}/></label>{register&&<small>Tối thiểu 10 ký tự. Tài khoản nghệ nhân do BQL cấp.</small>}{error&&<p role="alert" className="error">{error}</p>}<button className="btn full" disabled={busy}>{busy?'Đang xử lý…':register?'Tạo tài khoản':'Đăng nhập'}</button></form><div style={{display:'flex',alignItems:'center',gap:12,margin:'14px 0',color:'var(--muted)',fontSize:'12px',textTransform:'uppercase',letterSpacing:'0.08em'}}><span style={{flex:1,height:1,background:'var(--line)'}}/><span>hoặc</span><span style={{flex:1,height:1,background:'var(--line)'}}/></div><button type="button" className="btn outline full" onClick={handleGoogleLogin} disabled={busy} style={{display:'inline-flex',alignItems:'center',justifyContent:'center',gap:10,borderRadius:0}}><svg width="17" height="17" viewBox="0 0 24 24" aria-hidden="true"><path fill="#4285F4" d="M23.49 12.27c0-.79-.07-1.54-.2-2.27H12v4.3h6.45a5.52 5.52 0 0 1-2.39 3.62v3h3.87c2.26-2.08 3.56-5.15 3.56-8.65z"/><path fill="#34A853" d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.87-3a7.17 7.17 0 0 1-10.68-3.77H1.38v3.09A12 12 0 0 0 12 24z"/><path fill="#FBBC05" d="M5.38 14.32a7.2 7.2 0 0 1 0-4.64V6.59H1.38a12 12 0 0 0 0 10.82l4-3.09z"/><path fill="#EA4335" d="M12 4.75c1.76 0 3.34.61 4.58 1.8l3.44-3.44C17.95 1.19 15.24 0 12 0A12 12 0 0 0 1.38 6.59l4 3.09A7.17 7.17 0 0 1 12 4.75z"/></svg><span>Tiếp tục với Google</span></button><button className="text-link" style={{marginTop:14}} onClick={()=>{const next=!register;setRegister(next);setError('');navigate(next?'/dang-ky':'/dang-nhap',{replace:true});}}>{register?'Đã có tài khoản? Đăng nhập':'Chưa có tài khoản? Đăng ký'}</button><p className="muted">Tài khoản demo được ghi trong hướng dẫn dự án trên máy bạn.</p></div></section>;
}
export function NotFound(){return <section className="wrap page"><Empty title="Không tìm thấy trang"><Link className="btn" to="/">Về trang chủ</Link></Empty></section>;}
export {BatchOrder} from './BatchOrder';
