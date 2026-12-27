export default function SiteHeader({ onHome, homeDisabled = false, center, children }) {
  const brand = (
    <>
      <span className="brand-mark" aria-hidden="true">J</span>
      <span>mock<span className="brand-accent">test</span></span>
    </>
  )

  return (
    <header className="site-header">
      {onHome ? (
        <button
          className="brand"
          type="button"
          onClick={onHome}
          disabled={homeDisabled}
          aria-label="Go to home"
        >
          {brand}
        </button>
      ) : (
        <div className="brand" aria-label="Java Practice home">{brand}</div>
      )}
      {center && <div className="site-header-center">{center}</div>}
      <div className="site-header-actions">{children}</div>
    </header>
  )
}
