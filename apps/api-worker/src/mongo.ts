import { Env } from "./types";
import { LinkDocument, PartDocument } from "@dzajdrop/shared";

/**
 * MongoDB client using Atlas Data API for Cloudflare Workers
 */
export class MongoClient {
  constructor(private env: Env) {}

  private async makeRequest(
    method: string,
    action: string,
    body: any
  ): Promise<any> {
    const url = `${this.env.MONGODB_DATA_API_URL}/action/${action}`;

    const response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "api-key": this.env.MONGODB_DATA_API_KEY,
      },
      body: JSON.stringify({
        dataSource: this.env.MONGODB_CLUSTER,
        database: this.env.MONGODB_DATABASE,
        ...body,
      }),
    });

    if (!response.ok) {
      throw new Error(`MongoDB API error: ${response.statusText}`);
    }

    return await response.json();
  }

  async insertLink(link: LinkDocument): Promise<void> {
    await this.makeRequest("POST", "insertOne", {
      collection: "links",
      document: link,
    });
  }

  async insertPart(part: PartDocument): Promise<void> {
    await this.makeRequest("POST", "insertOne", {
      collection: "parts",
      document: part,
    });
  }

  async findLink(linkId: string): Promise<LinkDocument | null> {
    const result = await this.makeRequest("POST", "findOne", {
      collection: "links",
      filter: { linkId },
    });
    return result.document || null;
  }

  async findParts(linkId: string): Promise<PartDocument[]> {
    const result = await this.makeRequest("POST", "find", {
      collection: "parts",
      filter: { linkId },
      sort: { n: 1 },
    });
    return result.documents || [];
  }

  async updateLinkAccess(linkId: string): Promise<void> {
    await this.makeRequest("POST", "updateOne", {
      collection: "links",
      filter: { linkId },
      update: { $set: { lastAccessAt: Math.floor(Date.now() / 1000) } },
    });
  }

  async deleteLink(linkId: string): Promise<void> {
    await this.makeRequest("POST", "deleteOne", {
      collection: "links",
      filter: { linkId },
    });
  }

  async deleteParts(linkId: string): Promise<void> {
    await this.makeRequest("POST", "deleteMany", {
      collection: "parts",
      filter: { linkId },
    });
  }

  async listLinks(
    limit: number = 50,
    skip: number = 0
  ): Promise<LinkDocument[]> {
    const result = await this.makeRequest("POST", "find", {
      collection: "links",
      filter: {},
      sort: { createdAt: -1 },
      limit,
      skip,
    });
    return result.documents || [];
  }

  async close(): Promise<void> {
    // No cleanup needed for HTTP client
  }
}
