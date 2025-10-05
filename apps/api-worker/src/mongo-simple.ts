import { Env } from "./types";
import { LinkDocument, PartDocument } from "@dzajdrop/shared";

/**
 * Simple in-memory MongoDB client for initial testing
 * Replace with actual MongoDB when ready
 */
export class MongoClient {
  private links: Map<string, LinkDocument> = new Map();
  private parts: Map<string, PartDocument[]> = new Map();

  constructor(private env: Env) {}

  async insertLink(link: LinkDocument): Promise<void> {
    this.links.set(link.linkId, link);
    console.log(`[MONGO] Inserted link: ${link.linkId}`);
  }

  async insertPart(part: PartDocument): Promise<void> {
    const existing = this.parts.get(part.linkId) || [];
    existing.push(part);
    this.parts.set(
      part.linkId,
      existing.sort((a, b) => a.n - b.n)
    );
    console.log(`[MONGO] Inserted part ${part.n} for link: ${part.linkId}`);
  }

  async findLink(linkId: string): Promise<LinkDocument | null> {
    const link = this.links.get(linkId) || null;
    console.log(`[MONGO] Found link: ${linkId} = ${!!link}`);
    return link;
  }

  async findParts(linkId: string): Promise<PartDocument[]> {
    const parts = this.parts.get(linkId) || [];
    console.log(`[MONGO] Found ${parts.length} parts for link: ${linkId}`);
    return parts;
  }

  async updateLinkAccess(linkId: string): Promise<void> {
    const link = this.links.get(linkId);
    if (link) {
      link.lastAccessAt = Math.floor(Date.now() / 1000);
      this.links.set(linkId, link);
      console.log(`[MONGO] Updated access time for link: ${linkId}`);
    }
  }

  async deleteLink(linkId: string): Promise<void> {
    this.links.delete(linkId);
    console.log(`[MONGO] Deleted link: ${linkId}`);
  }

  async deleteParts(linkId: string): Promise<void> {
    this.parts.delete(linkId);
    console.log(`[MONGO] Deleted parts for link: ${linkId}`);
  }

  async listLinks(
    limit: number = 50,
    skip: number = 0
  ): Promise<LinkDocument[]> {
    const allLinks = Array.from(this.links.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(skip, skip + limit);
    console.log(
      `[MONGO] Listed ${allLinks.length} links (limit: ${limit}, skip: ${skip})`
    );
    return allLinks;
  }

  async close(): Promise<void> {
    console.log(`[MONGO] Connection closed`);
  }
}
