import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { Snowfall } from './components/shared/Snowfall';
import './i18n';
import './index.css';

createRoot(document.getElementById('root')!).render(
  <>
    <App />
    <Snowfall />
  </>,
);
