import { BrowserRouter, Navigate, Route, Routes, useLocation } from "react-router-dom";
import { CREOLE_HIDDEN } from "./config";
import { frenchPathForCreole } from "./data/topics";
import { LanguageProvider } from "./context/LanguageContext";
import { ArchivesPage } from "./pages/ArchivesPage";
import { HomePage } from "./pages/HomePage";
import { SectionPage } from "./pages/SectionPage";
import { StoryPage } from "./pages/StoryPage";

/** While Creole is hidden, send any /ht/... URL to the same page in French. */
function CreoleToFrench() {
  const location = useLocation();
  return <Navigate to={frenchPathForCreole(location.pathname) + location.search + location.hash} replace />;
}

export default function App() {
  return (
    <LanguageProvider>
      <BrowserRouter>
        <Routes>
          {CREOLE_HIDDEN && <Route path="/ht" element={<CreoleToFrench />} />}
          {CREOLE_HIDDEN && <Route path="/ht/*" element={<CreoleToFrench />} />}
          <Route path="/" element={<HomePage pageLang="fr" />} />
          <Route path="/ht" element={<HomePage pageLang="ht" />} />
          <Route path="/archives" element={<ArchivesPage pageLang="fr" />} />
          <Route path="/ht/archives" element={<ArchivesPage pageLang="ht" />} />
          <Route path="/story/:id" element={<StoryPage pageLang="fr" />} />
          <Route path="/ht/story/:id" element={<StoryPage pageLang="ht" />} />
          <Route path="/opinion" element={<Navigate to="/justice-a-lhaitienne" replace />} />
          <Route path="/ht/opinyon" element={<Navigate to="/ht/ayiti-ak-jistis" replace />} />
          <Route path="/commerce" element={<Navigate to="/economie" replace />} />
          <Route path="/ht/komes" element={<Navigate to="/ht/ekonomi" replace />} />
          <Route path="/developpement" element={<Navigate to="/economie" replace />} />
          <Route path="/ht/devlopman" element={<Navigate to="/ht/ekonomi" replace />} />
          <Route path="/ht/:sectionSlug" element={<SectionPage pageLang="ht" />} />
          <Route path="/:sectionSlug" element={<SectionPage pageLang="fr" />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </LanguageProvider>
  );
}
