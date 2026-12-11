import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import Upload from './pages/Upload.jsx';
import Gallery from './pages/Gallery.jsx';

const navClass = ({ isActive }) => `nav-link${isActive ? ' active' : ''}`;

export default function App() {
  return (
    <div className="app">
      <header className="topbar">
        <div className="topbar-inner">
          <NavLink to="/" className="brand">
            <span className="brand-mark" aria-hidden="true" />
            <span>Image Vault</span>
          </NavLink>
          <nav className="nav">
            <NavLink to="/" className={navClass} end>
              Upload
            </NavLink>
            <NavLink to="/gallery" className={navClass}>
              Gallery
            </NavLink>
          </nav>
        </div>
      </header>

      <main className="main">
        <Routes>
          <Route path="/" element={<Upload />} />
          <Route path="/gallery" element={<Gallery />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>

      <footer className="footer">
        Upload from anywhere &middot; download with the shared password.
      </footer>
    </div>
  );
}
