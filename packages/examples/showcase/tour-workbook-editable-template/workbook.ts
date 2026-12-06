import { renewals } from "./data";
import { buildRenewalTemplate } from "./schema";

export const buildArtifact = () => buildRenewalTemplate(renewals, "unused-in-preview");
