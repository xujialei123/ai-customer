-- 知识文档只建到草稿版本。切片和向量等检索阶段再加。

CREATE TABLE "knowledge_documents" (
    "id" UUID NOT NULL,
    "brand_id" UUID NOT NULL,
    "category" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "source_filename" TEXT,
    "object_key" TEXT,
    "mime" TEXT,
    "status" TEXT NOT NULL DEFAULT 'uploaded',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "knowledge_documents_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "knowledge_document_versions" (
    "id" UUID NOT NULL,
    "document_id" UUID NOT NULL,
    "version_no" INTEGER NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'draft',
    "valid_from" TIMESTAMPTZ(6),
    "valid_to" TIMESTAMPTZ(6),
    "published_at" TIMESTAMPTZ(6),
    "published_by" UUID,
    "body_text" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "knowledge_document_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "knowledge_documents_brand_id_status_idx" ON "knowledge_documents"("brand_id", "status");

CREATE UNIQUE INDEX "knowledge_document_versions_document_id_version_no_key" ON "knowledge_document_versions"("document_id", "version_no");

CREATE INDEX "knowledge_document_versions_status_idx" ON "knowledge_document_versions"("status");

ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_brand_id_fkey" FOREIGN KEY ("brand_id") REFERENCES "brands"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "knowledge_documents" ADD CONSTRAINT "knowledge_documents_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "knowledge_document_versions" ADD CONSTRAINT "knowledge_document_versions_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "knowledge_documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
