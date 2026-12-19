import { describe, expect, it } from "vitest";
import { oauthHeader, percentEncode, sign, signatureBaseString } from "@/server/services/x/oauth1";

// X's documented example ("Creating a signature", developer docs).
const doc = {
  consumerKey: "xvz1evFS4wEEPTGEFPHBog",
  consumerSecret: "kAcSOqF21Fu85e7zjz7ZN2U4ZRhfV3WpwPAoE3Z7kBw",
  token: "370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb",
  tokenSecret: "LswwdoUaIvS8ltyTt5jkRh4J50vUPVVHtR2YPi5kE",
};
const url = "https://api.twitter.com/1.1/statuses/update.json?include_entities=true";
const params = {
  status: "Hello Ladies + Gentlemen, a signed OAuth request!",
  oauth_consumer_key: doc.consumerKey,
  oauth_nonce: "kYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg",
  oauth_signature_method: "HMAC-SHA1",
  oauth_timestamp: "1318622958",
  oauth_token: doc.token,
  oauth_version: "1.0",
};

describe("OAuth 1.0a", () => {
  it("percent-encodes per RFC 3986", () => {
    expect(percentEncode("Ladies + Gentlemen!*'()")).toBe("Ladies%20%2B%20Gentlemen%21%2A%27%28%29");
    expect(percentEncode("☃")).toBe("%E2%98%83");
  });

  it("matches X's documented signature base string and signature", () => {
    const base = signatureBaseString("post", url, params);
    expect(base).toBe(
      "POST&https%3A%2F%2Fapi.twitter.com%2F1.1%2Fstatuses%2Fupdate.json&include_entities%3Dtrue%26oauth_consumer_key%3Dxvz1evFS4wEEPTGEFPHBog%26oauth_nonce%3DkYjzVBB8Y0ZFabxSWbWovY3uYSQ2pTgmZeNu2VS4cg%26oauth_signature_method%3DHMAC-SHA1%26oauth_timestamp%3D1318622958%26oauth_token%3D370773112-GmHxMAgYyLbNEtIKZeRNFsMKPR9EyMZeS9weJAEb%26oauth_version%3D1.0%26status%3DHello%2520Ladies%2520%252B%2520Gentlemen%252C%2520a%2520signed%2520OAuth%2520request%2521",
    );
    expect(sign(base, doc.consumerSecret, doc.tokenSecret)).toBe("hCtSmYh+iHYCEqBWrE7C7hYmtUk=");
  });

  it("builds the header with the same signature", () => {
    const h = oauthHeader(doc, "POST", url, {
      bodyParams: { status: params.status },
      nonce: params.oauth_nonce,
      timestamp: 1318622958,
    });
    expect(h).toMatch(/^OAuth oauth_consumer_key="xvz1evFS4wEEPTGEFPHBog", oauth_nonce=/);
    expect(h).toContain('oauth_signature="hCtSmYh%2BiHYCEqBWrE7C7hYmtUk%3D"');
    expect(h).not.toContain(doc.consumerSecret);
    expect(h).not.toContain(doc.tokenSecret);
  });
});
