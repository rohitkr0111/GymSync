export function Brand({demo = false}: {demo?: boolean}) {
  return <div className="brand">
    <img src="/mark.svg" width="36" height="36" alt="GymSync" />
    <span className="brand-name" aria-hidden="true">Gym<span>Sync</span></span>
    {demo && <span className="demo-label">Demo</span>}
  </div>
}
