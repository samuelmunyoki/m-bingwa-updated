import { NextResponse } from "next/server";
import { api } from "@/convex/_generated/api";
import { convexClient } from "@/convex/client";

// Read by the mobile app's Airtime page. Switched off = no partner details are sent.
export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const partner = await convexClient.query(api.features.airtimePartner.get, {});
    if (!partner?.enabled) return NextResponse.json({ enabled: false });

    const { name, headline, description, phone, buttonText, link, bannerUrl, updatedAt } = partner;
    return NextResponse.json({
      enabled: true,
      name,
      headline,
      description,
      phone,
      buttonText,
      link,
      bannerUrl,
      updatedAt,
    });
  } catch (error: any) {
    return NextResponse.json(
      { error: error.message || "Failed to fetch airtime partner" },
      { status: 500 }
    );
  }
}
