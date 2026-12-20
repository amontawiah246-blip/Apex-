import './utils/initialChartView';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import './index.css';
import { installSheetGesture } from './ui/sheetGesture';

installSheetGesture();

createRoot(document.getElementById('root')!).render(<App />);
