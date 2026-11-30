export default function ChristmasDecor() {
  return <div className="christmas-decor" aria-hidden="true">
    {Array.from({ length: 18 }, (_, i) => <span key={i} className="christmas-flake" style={{left: `${(i * 37 + 7) % 100}%`, animationDuration: `${10 + i % 7}s`, animationDelay: `${-i * 1.3}s`, fontSize: `${10 + i % 5 * 3}px`}}>❄</span>)}
    <div className="christmas-sleigh">🦌🦌🛷🎅</div>
  </div>;
}
