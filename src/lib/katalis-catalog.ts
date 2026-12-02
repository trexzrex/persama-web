import config from "@payload-config";
import { getPayload } from "payload";

import { isCalendarDate, isHttpsUrl, isKatalisSlug } from "../collections/KatalisLomba";
import { applicationEnabled, applicationRequestAllowed, APPLICATION_SLUG, catalogEnabled } from "./katalis-local";
import { authorizeCatalog, productionCatalogEnabled } from "./katalis-catalog-access";

function json(data: unknown, status = 200) {
  return Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
}

function publicStages(value: unknown) {
  if (!Array.isArray(value) || value.length === 0 || value.length > 30) return null;
  const stages: { name: string; date: string | null }[] = [];
  for (const stage of value as unknown[]) {
    if (!stage || typeof stage !== "object" || !("name" in stage) || typeof stage.name !== "string") return null;
    const date = "date" in stage ? stage.date : null;
    if (date == null || date === "") stages.push({ name: stage.name, date: null });
    else if (typeof date === "string" && isCalendarDate(date)) stages.push({ name: stage.name, date });
    else return null;
  }
  return stages;
}

export async function readKatalisCatalog(request: Request, slug?: string) {
  const application = applicationEnabled();
  const production = productionCatalogEnabled();
  if (production && !authorizeCatalog(request.headers.get("authorization"))) {
    return json({ error: "Akses katalog ditolak." }, 401);
  }
  if ((!production && !application && !catalogEnabled()) || (slug !== undefined && !isKatalisSlug(slug)) ||
      (!application && slug === APPLICATION_SLUG) ||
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
        ...(selectedSlug !== undefined ? { slug: { equals: selectedSlug } } : {}),
      },
      select: {
        slug: true, title: true, category: true, summary: true, description: true,
        organizer: true, requirements: true, fee: true, sourceUrl: true,
        registrationMode: true, registrationUrl: true, registrationDeadline: true, attendanceStages: true,
      },
    });
    // Skip incomplete legacy records without blocking the rest of the catalog.
    const entries = docs.flatMap((doc) => {
      // The application test entry is never part of the public catalog.
      if (!application && doc.slug === APPLICATION_SLUG) return [];
      const attendanceStages = publicStages(doc.attendanceStages);
      if (!attendanceStages || !isKatalisSlug(doc.slug) || !isCalendarDate(doc.registrationDeadline) ||
          ![doc.title, doc.category, doc.summary, doc.description, doc.organizer, doc.requirements].every(value => typeof value === "string" && value.trim()) ||
          !isHttpsUrl(doc.sourceUrl) || (doc.registrationMode !== "mandiri" && doc.registrationMode !== "sekolah") ||
          (doc.registrationMode === "mandiri" && !isHttpsUrl(doc.registrationUrl))) return [];
      return [{
        slug: doc.slug,
        title: doc.title,
        category: doc.category,
        summary: doc.summary,
        description: doc.description,
        organizer: doc.organizer,
        requirements: doc.requirements,
        fee: doc.fee ?? null,
        sourceUrl: doc.sourceUrl,
        registrationMode: doc.registrationMode,
        registrationUrl: doc.registrationMode === "mandiri" ? doc.registrationUrl ?? null : null,
        registrationDeadline: doc.registrationDeadline,
        attendanceStages,
      }];
    });
    if (slug === undefined) return json({ entries });
    return entries[0] ? json(entries[0]) : json({ error: "Lomba tidak ditemukan." }, 404);
  } catch {
    return json({ error: "Katalog Webpersama sedang tidak tersedia." }, 503);
  }
}
