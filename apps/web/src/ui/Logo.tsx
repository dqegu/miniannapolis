/**
 * The MiniAnnapolis wordmark: chunky italic Y2K letters, white with a hot-pink
 * outline, a heart dotting the first "i" and a sparkle at the end.
 */
export function Logo({ size = 34 }: { size?: number }) {
  return (
    <span className="logo" style={{ fontSize: size }} aria-label="MiniAnnapolis" role="img">
      <span aria-hidden>
        m<span className="logo-i">ı<svg className="logo-heart" viewBox="0 0 24 22"><path d="M12 21s-9-5.6-9-12a5 5 0 0 1 9-3 5 5 0 0 1 9 3c0 6.4-9 12-9 12z" /></svg></span>niannapolis
        <svg className="logo-star" viewBox="0 0 24 24"><path d="M12 0l2.6 9.4L24 12l-9.4 2.6L12 24l-2.6-9.4L0 12l9.4-2.6z" /></svg>
      </span>
    </span>
  );
}
