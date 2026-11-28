
import { useEffect } from "react";
import { handleMaheMicrosoftRedirect } from "../modules/teamsAttendance/maheMicrosoftAuth";

export default function MsalRedirectHandler() {
  useEffect(() => {
    handleMaheMicrosoftRedirect().catch((error) => {
      console.error("[MAHE MSAL] Redirect handling failed:", error);
    });
  }, []);

  return null;
}
