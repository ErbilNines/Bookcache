import Icon from '../components/Icon.jsx';
import bookcacheLogo from '../assets/bookcache-logo.svg';

const REPO_URL = 'https://github.com/ErbilNines/Bookcache';
const UPSTREAM_URL = 'https://github.com/eirthae/bookstash';
const LICENSE_URL = `${REPO_URL}/blob/main/LICENSE`;
const VERSION_LABEL = 'Version 0.1.1 (Bookcache fork)';

const CHANGES = [
  'AO3 x/? sync safeguard: keeps works with unknown chapter totals ongoing with follow enabled instead of prematurely completing or unfollowing.',
  'Default status and tag preservation: missing AO3 statuses default to ongoing, and updateWork merges patches without wiping tags.',
  'Side-by-side Android identity: packaged as com.erbilnines.bookcache with updated CI build tooling.',
];

export function AboutScreen({ onBack }) {
  const openExternal = (url) => { window.open(url, '_blank', 'noopener,noreferrer'); };

  return (
    <div className="screen view-enter">
      <div className="appbar">
        <button className="iconbtn" aria-label="Back" onClick={onBack}><Icon icon="solar:arrow-left-linear" size={23} /></button>
        <div className="title-sm">About Bookcache</div>
      </div>
      <div className="scroll about-scroll">
        <section className="about-hero" aria-labelledby="about-name">
          <img className="about-logo" src={bookcacheLogo} alt="Bookcache open-book logo" />
          <h1 id="about-name">Bookcache</h1>
          <div className="about-version">{VERSION_LABEL}</div>
        </section>

        <div className="about-content">
          <p className="about-summary">Bookcache is an offline library and reading tracker for Android, forked from BookStash.</p>

          <section className="about-section">
            <h2>Changes vs. upstream</h2>
            <ul className="about-changes">
              {CHANGES.map((change) => <li key={change}>{change}</li>)}
            </ul>
          </section>

          <section className="about-section">
            <h2>Credits &amp; upstream</h2>
            <p className="about-copy">Based on BookStash by eirthae (original license and attribution preserved).</p>
            <button className="about-link-card pressable" onClick={() => openExternal(UPSTREAM_URL)}>
              <span className="about-link-icon"><Icon icon="solar:code-square-linear" size={22} /></span>
              <span className="about-link-text">
                <strong>Original BookStash repository</strong>
                <span>github.com/eirthae/bookstash</span>
              </span>
              <Icon icon="solar:arrow-right-up-linear" size={18} />
            </button>
          </section>

          <section className="about-section">
            <h2>Support / Links</h2>
            <button className="about-link-card pressable" onClick={() => openExternal(REPO_URL)}>
              <span className="about-link-icon"><Icon icon="solar:code-square-linear" size={22} /></span>
              <span className="about-link-text">
                <strong>View source code</strong>
                <span>Open the Bookcache repository on GitHub</span>
              </span>
              <Icon icon="solar:arrow-right-up-linear" size={18} />
            </button>
            <button className="about-link-card pressable" onClick={() => openExternal(LICENSE_URL)}>
              <span className="about-link-icon"><Icon icon="solar:document-text-linear" size={22} /></span>
              <span className="about-link-text">
                <strong>Licenses</strong>
                <span>App and open-source license information</span>
              </span>
              <Icon icon="solar:arrow-right-up-linear" size={18} />
            </button>
          </section>
        </div>
      </div>
    </div>
  );
}
