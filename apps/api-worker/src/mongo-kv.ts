import { Env } from "./types";
import { LinkDocument, PartDocument } from "@dzajdrop/shared";

/**
 * MongoDB client using KV store for persistence in Cloudflare Workers
 */
export class MongoClient {
  constructor(private env: Env) {}

  async insertLink(link: LinkDocument): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available, storing in memory only`);
      return;
    }

    await this.env.CACHE_KV.put(`link:${link.linkId}`, JSON.stringify(link), {
      expirationTtl: link.exp
        ? link.exp - Math.floor(Date.now() / 1000)
        : undefined,
    });
    console.log(`[MONGO-KV] Inserted link: ${link.linkId}`);
  }

  async insertPart(part: PartDocument): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available, storing in memory only`);
      return;
    }

    // Store individual part
    await this.env.CACHE_KV.put(
      `part:${part.linkId}:${part.n}`,
      JSON.stringify(part)
    );

    // Update parts index
    const partsKey = `parts:${part.linkId}`;
    const existingParts = await this.env.CACHE_KV.get(partsKey);
    const partNumbers = existingParts ? JSON.parse(existingParts) : [];

    if (!partNumbers.includes(part.n)) {
      partNumbers.push(part.n);
      partNumbers.sort((a: number, b: number) => a - b);

      await this.env.CACHE_KV.put(partsKey, JSON.stringify(partNumbers));
    }

    console.log(`[MONGO-KV] Inserted part ${part.n} for link: ${part.linkId}`);
  }

  async findLink(linkId: string): Promise<LinkDocument | null> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return null;
    }

    const linkData = await this.env.CACHE_KV.get(`link:${linkId}`);
    if (!linkData) {
      console.log(`[MONGO-KV] Link not found: ${linkId}`);
      return null;
    }

    const link = JSON.parse(linkData) as LinkDocument;
    console.log(`[MONGO-KV] Found link: ${linkId}`);
    return link;
  }

  async findParts(linkId: string): Promise<PartDocument[]> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return [];
    }

    // Get parts index
    const partsData = await this.env.CACHE_KV.get(`parts:${linkId}`);
    if (!partsData) {
      console.log(`[MONGO-KV] No parts found for link: ${linkId}`);
      return [];
    }

    const partNumbers = JSON.parse(partsData) as number[];
    const parts: PartDocument[] = [];

    // Get each part
    for (const partNumber of partNumbers) {
      const partData = await this.env.CACHE_KV.get(
        `part:${linkId}:${partNumber}`
      );
      if (partData) {
        parts.push(JSON.parse(partData));
      }
    }

    console.log(`[MONGO-KV] Found ${parts.length} parts for link: ${linkId}`);
    return parts.sort((a, b) => a.n - b.n);
  }

  async updateLinkAccess(linkId: string): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return;
    }

    const linkData = await this.env.CACHE_KV.get(`link:${linkId}`);
    if (linkData) {
      const link = JSON.parse(linkData) as LinkDocument;
      link.lastAccessAt = Math.floor(Date.now() / 1000);

      await this.env.CACHE_KV.put(`link:${linkId}`, JSON.stringify(link), {
        expirationTtl: link.exp
          ? link.exp - Math.floor(Date.now() / 1000)
          : undefined,
      });
      console.log(`[MONGO-KV] Updated access time for link: ${linkId}`);
    }
  }

  async updatePartsLinkId(oldLinkId: string, newLinkId: string): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return;
    }

    // Get existing parts for old linkId
    const oldPartsData = await this.env.CACHE_KV.get(`parts:${oldLinkId}`);
    if (!oldPartsData) {
      console.log(`[MONGO-KV] No parts found for old linkId: ${oldLinkId}`);
      return;
    }

    const partNumbers = JSON.parse(oldPartsData) as number[];
    const updatedParts: PartDocument[] = [];

    // Move each part to new linkId
    for (const partNumber of partNumbers) {
      const oldPartKey = `part:${oldLinkId}:${partNumber}`;
      const newPartKey = `part:${newLinkId}:${partNumber}`;

      const partData = await this.env.CACHE_KV.get(oldPartKey);
      if (partData) {
        const part = JSON.parse(partData) as PartDocument;
        part.linkId = newLinkId; // Update the linkId in the part document

        // Store with new key
        await this.env.CACHE_KV.put(newPartKey, JSON.stringify(part));
        updatedParts.push(part);

        // Delete old key
        await this.env.CACHE_KV.delete(oldPartKey);
      }
    }

    // Update parts index
    await this.env.CACHE_KV.put(
      `parts:${newLinkId}`,
      JSON.stringify(partNumbers)
    );

    // Delete old parts index
    await this.env.CACHE_KV.delete(`parts:${oldLinkId}`);

    console.log(
      `[MONGO-KV] Updated ${updatedParts.length} parts from linkId ${oldLinkId} to ${newLinkId}`
    );
  }

  async deleteLink(linkId: string): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return;
    }

    await this.env.CACHE_KV.delete(`link:${linkId}`);
    console.log(`[MONGO-KV] Deleted link: ${linkId}`);
  }

  async deleteParts(linkId: string): Promise<void> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return;
    }

    // Get parts index
    const partsData = await this.env.CACHE_KV.get(`parts:${linkId}`);
    if (partsData) {
      const partNumbers = JSON.parse(partsData) as number[];

      // Delete each part
      for (const partNumber of partNumbers) {
        await this.env.CACHE_KV.delete(`part:${linkId}:${partNumber}`);
      }

      // Delete parts index
      await this.env.CACHE_KV.delete(`parts:${linkId}`);
    }

    console.log(`[MONGO-KV] Deleted parts for link: ${linkId}`);
  }

  async listLinks(
    limit: number = 50,
    skip: number = 0
  ): Promise<LinkDocument[]> {
    if (!this.env.CACHE_KV) {
      console.log(`[MONGO-KV] No KV available`);
      return [];
    }

    // List all link keys
    const linksList = await this.env.CACHE_KV.list({ prefix: "link:" });
    const links: LinkDocument[] = [];

    for (const key of linksList.keys) {
      const linkData = await this.env.CACHE_KV.get(key.name);
      if (linkData) {
        links.push(JSON.parse(linkData));
      }
    }

    // Sort by creation time (newest first) and apply pagination
    const sortedLinks = links
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(skip, skip + limit);

    console.log(
      `[MONGO-KV] Listed ${sortedLinks.length} links (limit: ${limit}, skip: ${skip})`
    );
    return sortedLinks;
  }

  async close(): Promise<void> {
    console.log(`[MONGO-KV] Connection closed`);
  }
}
