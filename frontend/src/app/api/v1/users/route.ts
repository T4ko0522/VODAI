import type { NextRequest } from "next/server";
import { NextResponse } from "next/server";
import { users } from "@/services/UserService";

export async function GET(_request: NextRequest) {
  // Return the list of users as JSON
  return NextResponse.json(users);
}

export async function POST(request: NextRequest) {
  const body = await request.json();
  const { name, email } = body;

  if (!name || !email) {
    return NextResponse.json(
      { error: "Name and email are required" },
      { status: 400 },
    );
  }

  const newUser = {
    id: users.length > 0 ? users[users.length - 1].id + 1 : 1,
    name,
    email,
  };
  users.push(newUser);

  // console.log(users);
  return NextResponse.json(newUser, { status: 201 });
}
