import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { msal, noteReauth } from './lib/auth';
import { authConfigured, config } from './lib/config';
import App from './App';
import './styles.css';
import './round2.css';
import { applySavedTheme } from './lib/theme';

// Paint in the theme this device used last, before anything renders.
applySavedTheme();

async function start() {
  if (authConfigured && !config.devUser) {
    await msal.initialize();
    // Finishes a sign-in redirect and remembers who signed in.
    const result = await msal.handleRedirectPromise().catch((err) => {
      console.error(err);
      return null;
    });
    if (result?.account) {
      msal.setActiveAccount(result.account);
      noteReauth();
    }
    else if (!msal.getActiveAccount() && msal.getAllAccounts()[0]) msal.setActiveAccount(msal.getAllAccounts()[0]);
  }
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App />
    </StrictMode>,
  );
}

void start();
