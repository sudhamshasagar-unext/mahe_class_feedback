
import {
  PublicClientApplication,
  InteractionRequiredAuthError,
} from "@azure/msal-browser";

const clientId = import.meta.env.VITE_MAHE_MS_CLIENT_ID?.trim();
const tenantId = import.meta.env.VITE_MAHE_MS_TENANT_ID?.trim();

export const isMaheMicrosoftConfigured = Boolean(clientId && tenantId);

export const maheLoginRequest = {
  scopes: [
    "User.Read",
    "ChatMessage.Send",
    "OnlineMeetings.Read",
    "OnlineMeetings.ReadWrite",
    "OnlineMeetingArtifact.Read.All",
  ],
};

export const maheMsalInstance = isMaheMicrosoftConfigured
  ? new PublicClientApplication({
      auth: {
        clientId,
        authority: `https://login.microsoftonline.com/${tenantId}`,
        redirectUri: window.location.origin,
        navigateToLoginRequestUrl: false,
      },
      cache: {
        cacheLocation: "sessionStorage",
        storeAuthStateInCookie: false,
      },
    })
  : null;

let initializationPromise = null;
let redirectPromise = null;

async function initializeMaheMsal() {
  if (!maheMsalInstance) {
    throw new Error(
      "Microsoft configuration missing. Check VITE_MAHE_MS_CLIENT_ID and VITE_MAHE_MS_TENANT_ID."
    );
  }

  if (!initializationPromise) {
    initializationPromise = maheMsalInstance.initialize().catch((error) => {
      initializationPromise = null;
      throw error;
    });
  }

  await initializationPromise;
}

export async function handleMaheMicrosoftRedirect() {
  await initializeMaheMsal();

  if (!redirectPromise) {
    redirectPromise = maheMsalInstance
      .handleRedirectPromise()
      .then((response) => {
        if (response?.account) {
          maheMsalInstance.setActiveAccount(response.account);
          console.log(
            "[MAHE MSAL] Login successful:",
            response.account.username
          );
        }

        const account =
          response?.account ||
          maheMsalInstance.getActiveAccount() ||
          maheMsalInstance.getAllAccounts()[0] ||
          null;

        if (account) {
          maheMsalInstance.setActiveAccount(account);
        }

        return account;
      })
      .catch((error) => {
        redirectPromise = null;
        throw error;
      });
  }

  return redirectPromise;
}

export async function getMaheMicrosoftAccount() {
  return handleMaheMicrosoftRedirect();
}

// Microsoft sign-in using the current browser tab.
export async function signInMaheMicrosoft() {
  await handleMaheMicrosoftRedirect();

  await maheMsalInstance.loginRedirect({
    ...maheLoginRequest,
    prompt: "select_account",
  });
}

export async function getMaheMicrosoftAccessToken() {
  const account = await handleMaheMicrosoftRedirect();

  if (!account) {
    throw new Error(
      "Sign in to your Microsoft 365 account before continuing."
    );
  }

  try {
    const result = await maheMsalInstance.acquireTokenSilent({
      ...maheLoginRequest,
      account,
    });

    return result.accessToken;
  } catch (error) {
    if (error instanceof InteractionRequiredAuthError) {
      // Return to the same application after additional consent/login.
      await maheMsalInstance.acquireTokenRedirect({
        ...maheLoginRequest,
        account,
      });

      return null;
    }

    throw error;
  }
}

export async function signOutMaheMicrosoft() {
  const account = await handleMaheMicrosoftRedirect();

  if (account) {
    await maheMsalInstance.logoutRedirect({
      account,
      postLogoutRedirectUri: window.location.origin,
    });
  }
}
