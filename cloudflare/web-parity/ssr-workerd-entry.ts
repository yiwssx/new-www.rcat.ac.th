// Only used by the offline workerd smoke. No deploy workflow imports this module.
import { handlePublicSsrCandidate } from "./ssr-candidate";

export default { fetch: handlePublicSsrCandidate };
