import config from "@payload-config";
import { getPayload } from "payload";

import { HIDDEN_KATALIS_SLUG, isKatalisSlug } from "./katalis-catalog-fields";
import { projectCatalogEntry } from "./katalis-catalog-entry";
import { applicationEnabled, applicationRequestAllowed, APPLICATION_SLUG, catalogEnabled } from "./katalis-local";
import { authorizeCatalog, productionCatalogEnabled } from "./katalis-catalog-access";
import { registrationConfig, registrationIntakeEnabled } from "./katalis-registration-access";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

export async function readKatalisCatalog(request: Request, slug?: string) {
  const application = applicationEnabled();
  const production = productionCatalogEnabled();
  const registration = production && registrationIntakeEnabled() && Boolean(registrationConfig());
  if (production && !authorizeCatalog(request.headers.get("authorization"))) {
    return json({ error: "Akses katalog ditolak." }, 401);
  }
  if ((!production && !application && !catalogEnabled()) || (slug !== undefined && !isKatalisSlug(slug)) ||
      slug === HIDDEN_KATALIS_SLUG || (!application && slug === APPLICATION_SLUG) ||
      (application && (!applicationRequestAllowed(request) || (slug !== undefined && slug !== APPLICATION_SLUG)))) {
    return json({ error: "Lomba tidak ditemukan." }, 404);
  }
  const selectedSlug = application ? APPLICATION_SLUG : slug;
  try {
    const payload = await getPayload({ config });
    const { docs } = await payload.find({
      collection: "katalis-lomba",
      // System read for the public catalog: no caller-supplied queries or draft access.
      overrideAccess: true,
      draft: false,
      depth: 0,
      limit: selectedSlug === undefined ? 100 : 1,
      sort: "-updatedAt",
      where: {
        _status: { equals: "published" },
        slug: selectedSlug !== undefined ? { equals: selectedSlug } : { not_in: [APPLICATION_SLUG, HIDDEN_KATALIS_SLUG] },
      },
      select: {
        slug: true, title: true, category: true, summary: true, description: true,
        organizer: true, requirements: true, fee: true, sourceUrl: true,
        registrationMode: true, registrationUrl: true, registrationDeadline: true, attendanceStages: true,
        ...(registration ? { _status: true, applicationDeadline: true, applicationReviewer: true } : {}),
      },
    });
    // Skip incomplete legacy records without blocking the rest of the catalog.
    const entries = docs.map(doc => projectCatalogEntry(doc, { application, registration })).filter(entry => entry !== null);
    if (slug === undefined) return json({ entries });
    return entries[0] ? json(entries[0]) : json({ error: "Lomba tidak ditemukan." }, 404);
  } catch {
    return json({ error: "Katalog Webpersama sedang tidak tersedia." }, 503);
  }
}
