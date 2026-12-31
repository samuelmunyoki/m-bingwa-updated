// Switched off 2026-12-31: this listed every user to anyone who opened it.
export async function GET() {
  return new Response("Not found", { status: 404 });
}

// import { api } from "@/convex/_generated/api";
// import { convexClient } from "@/convex/client"; // You need to set up a Convex client instance
//
// export async function GET() {
//   const users = await convexClient.query(api.users.getAllUsers, {});
//   return Response.json({ users });
// }
