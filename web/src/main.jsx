import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App.jsx';
import './standalone-ui.css';
import './tokens.css';
import './top-menu/top-menu.css';
import './mode-modal/mode-modal.css';
import './th-bridge.css';
import './diagram-kit/diagram-kit.css';
import './diagram-kit/controls/diagram-controls.css';
import './components/JsonPane.css';
import './run-observability/run-observability.css';
import './floating-dialog/floating-dialog.css';
import './app.css';

createRoot(document.getElementById('root')).render(<App />);
