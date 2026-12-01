-- Additive Payload schema for the KATALIS catalog. Applied in one transaction.
CREATE TYPE "public"."enum_katalis_lomba_registration_mode" AS ENUM('mandiri', 'sekolah');
CREATE TYPE "public"."enum_katalis_lomba_status" AS ENUM('draft', 'published');
CREATE TYPE "public"."enum__katalis_lomba_v_version_registration_mode" AS ENUM('mandiri', 'sekolah');
CREATE TYPE "public"."enum__katalis_lomba_v_version_status" AS ENUM('draft', 'published');
CREATE TABLE "katalis_lomba_attendance_stages" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" varchar PRIMARY KEY NOT NULL,
	"name" varchar,
	"date" varchar
);

CREATE TABLE "katalis_lomba" (
	"id" serial PRIMARY KEY NOT NULL,
	"title" varchar,
	"slug" varchar,
	"category" varchar,
	"summary" varchar,
	"description" varchar,
	"organizer" varchar,
	"requirements" varchar,
	"fee" varchar,
	"source_url" varchar,
	"registration_mode" "enum_katalis_lomba_registration_mode",
	"registration_url" varchar,
	"registration_deadline" varchar,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"_status" "enum_katalis_lomba_status" DEFAULT 'draft'
);

CREATE TABLE "_katalis_lomba_v_version_attendance_stages" (
	"_order" integer NOT NULL,
	"_parent_id" integer NOT NULL,
	"id" serial PRIMARY KEY NOT NULL,
	"name" varchar,
	"date" varchar,
	"_uuid" varchar
);

CREATE TABLE "_katalis_lomba_v" (
	"id" serial PRIMARY KEY NOT NULL,
	"parent_id" integer,
	"version_title" varchar,
	"version_slug" varchar,
	"version_category" varchar,
	"version_summary" varchar,
	"version_description" varchar,
	"version_organizer" varchar,
	"version_requirements" varchar,
	"version_fee" varchar,
	"version_source_url" varchar,
	"version_registration_mode" "enum__katalis_lomba_v_version_registration_mode",
	"version_registration_url" varchar,
	"version_registration_deadline" varchar,
	"version_updated_at" timestamp(3) with time zone,
	"version_created_at" timestamp(3) with time zone,
	"version__status" "enum__katalis_lomba_v_version_status" DEFAULT 'draft',
	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
	"latest" boolean
);

ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "katalis_lomba_id" integer;
ALTER TABLE "katalis_lomba_attendance_stages" ADD CONSTRAINT "katalis_lomba_attendance_stages_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."katalis_lomba"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "_katalis_lomba_v_version_attendance_stages" ADD CONSTRAINT "_katalis_lomba_v_version_attendance_stages_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_katalis_lomba_v"("id") ON DELETE cascade ON UPDATE no action;
ALTER TABLE "_katalis_lomba_v" ADD CONSTRAINT "_katalis_lomba_v_parent_id_katalis_lomba_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."katalis_lomba"("id") ON DELETE set null ON UPDATE no action;
CREATE INDEX "katalis_lomba_attendance_stages_order_idx" ON "katalis_lomba_attendance_stages" USING btree ("_order");
CREATE INDEX "katalis_lomba_attendance_stages_parent_id_idx" ON "katalis_lomba_attendance_stages" USING btree ("_parent_id");
CREATE UNIQUE INDEX "katalis_lomba_slug_idx" ON "katalis_lomba" USING btree ("slug");
CREATE INDEX "katalis_lomba_updated_at_idx" ON "katalis_lomba" USING btree ("updated_at");
CREATE INDEX "katalis_lomba_created_at_idx" ON "katalis_lomba" USING btree ("created_at");
CREATE INDEX "katalis_lomba__status_idx" ON "katalis_lomba" USING btree ("_status");
CREATE INDEX "_katalis_lomba_v_version_attendance_stages_order_idx" ON "_katalis_lomba_v_version_attendance_stages" USING btree ("_order");
CREATE INDEX "_katalis_lomba_v_version_attendance_stages_parent_id_idx" ON "_katalis_lomba_v_version_attendance_stages" USING btree ("_parent_id");
CREATE INDEX "_katalis_lomba_v_parent_idx" ON "_katalis_lomba_v" USING btree ("parent_id");
CREATE INDEX "_katalis_lomba_v_version_version_slug_idx" ON "_katalis_lomba_v" USING btree ("version_slug");
CREATE INDEX "_katalis_lomba_v_version_version_updated_at_idx" ON "_katalis_lomba_v" USING btree ("version_updated_at");
CREATE INDEX "_katalis_lomba_v_version_version_created_at_idx" ON "_katalis_lomba_v" USING btree ("version_created_at");
CREATE INDEX "_katalis_lomba_v_version_version__status_idx" ON "_katalis_lomba_v" USING btree ("version__status");
CREATE INDEX "_katalis_lomba_v_created_at_idx" ON "_katalis_lomba_v" USING btree ("created_at");
CREATE INDEX "_katalis_lomba_v_updated_at_idx" ON "_katalis_lomba_v" USING btree ("updated_at");
CREATE INDEX "_katalis_lomba_v_latest_idx" ON "_katalis_lomba_v" USING btree ("latest");
ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_katalis_lomba_fk" FOREIGN KEY ("katalis_lomba_id") REFERENCES "public"."katalis_lomba"("id") ON DELETE cascade ON UPDATE no action;
CREATE INDEX "payload_locked_documents_rels_katalis_lomba_id_idx" ON "payload_locked_documents_rels" USING btree ("katalis_lomba_id");

-- Supabase Data API roles have no row policies; Payload connects as postgres.
ALTER TABLE public."katalis_lomba" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."katalis_lomba_attendance_stages" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."_katalis_lomba_v" ENABLE ROW LEVEL SECURITY;
ALTER TABLE public."_katalis_lomba_v_version_attendance_stages" ENABLE ROW LEVEL SECURITY;
