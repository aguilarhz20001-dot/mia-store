import Image from "next/image";
import Link from "next/link";
import { ShoppingBag, MessageCircle } from "lucide-react";
import TrustBar from "./TrustBar";
import { whatsappLink, DEFAULT_WHATSAPP_MESSAGE } from "@/lib/contact";

export default function HomeHero() {
  return (
    <section className="mx-auto max-w-7xl px-4 sm:px-8 pt-5 lg:pt-8">
      <div className="holiday-showcase">
      <div className="holiday-side"><Image src="/navidad/izquierda.webp" alt="Ropa y decoración navideña" fill sizes="25vw" className="object-cover" /></div>
      <div className="christmas-hero">
        <Image src="/navidad/escaparate.webp" alt="Decoración navideña con regalos, ropa y accesorios" fill priority sizes="100vw" className="christmas-hero-image" />
        <div className="christmas-hero-content">
          <Image src="/navidad/banner.webp" alt="Esta Navidad, regala ilusión en Mia Store" width={1400} height={560} className="holiday-banner" priority />
          <p className="christmas-kicker">✦ La magia de regalar ✦</p>
          <h1 className="font-script font-bold text-5xl sm:text-6xl lg:text-7xl leading-tight text-brand-pink-dark">Esta Navidad, regala ilusión</h1>
          <p className="font-script text-2xl sm:text-3xl text-brand-ink mt-2">Tu tienda en Chimaltenango</p>
          <p className="mt-3 text-sm sm:text-base text-brand-ink/80">Ropa, accesorios, calzado y detalles para compartir esta Navidad.</p>
          <div className="mt-6 flex flex-col sm:flex-row flex-wrap justify-center gap-3">
            <Link href="/tienda" className="btn-primary inline-flex items-center justify-center gap-2 px-6 py-3.5 font-semibold"><ShoppingBag size={19} /> Ver productos</Link>
            <a href={whatsappLink(DEFAULT_WHATSAPP_MESSAGE)} target="_blank" rel="noopener noreferrer" className="btn-outline inline-flex items-center justify-center gap-2 px-6 py-3.5 font-semibold"><MessageCircle size={19} className="text-[#25D366]" /> WhatsApp</a>
          </div>
        </div>
      </div>
      <div className="holiday-side"><Image src="/navidad/derecha.webp" alt="Accesorios y regalos navideños" fill sizes="25vw" className="object-cover" /></div>
      </div>
      <div className="mt-5 lg:mt-8"><TrustBar /></div>
    </section>
  );
}
