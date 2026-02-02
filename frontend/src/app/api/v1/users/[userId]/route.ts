import type { NextRequest } from "next/server";
import type { GetResponse } from "./schema";
import { guard } from "@libts/trycatch";
import { apiLogger } from "@v1/(lib)/apiLogger";
import { verifyNext } from "@v1/(lib)/auth";
import { ErrResp } from "@v1/(schema)/ErrorResponseSchema";

import { users } from "@/services/UserService";

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const { AppResponse } = apiLogger(request);

  try {
    //////////////////////////
    /// / Verify JWT Token ////
    //////////////////////////
    const [_, err] = await guard(() => verifyNext(request));
    if (err)
      return AppResponse(...ErrResp.parse(401), err);
    //////////////////////////

    const { userId } = await params;
    const id = Number.parseInt(userId, 10);

    if (Number.isNaN(id))
      return AppResponse(...ErrResp.parse(400), "Invalid user ID");

    const user = users.find(u => u.id === id);

    if (!user)
      return AppResponse(...ErrResp.parse(404), "User not found");

    return AppResponse<GetResponse>(user);
  }
  catch (error) {
    return AppResponse(...ErrResp.parse(500), error);
  }
}

export async function PUT(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const { AppResponse } = apiLogger(request);

  try {
    //////////////////////////
    /// / Verify JWT Token ////
    //////////////////////////
    const [_, err] = await guard(() => verifyNext(request));
    if (err)
      return AppResponse(...ErrResp.parse(401), err);
    //////////////////////////

    const { userId } = await params;
    const id = Number.parseInt(userId, 10);

    if (Number.isNaN(id))
      return AppResponse(...ErrResp.parse(400), "Invalid user ID");

    const body = await request.json();
    const { name, email } = body;

    if (!name || !email) {
      return AppResponse(...ErrResp.parse(400), "Name and email are required");
    }

    const userIndex = users.findIndex(u => u.id === id);

    if (userIndex === -1) {
      return AppResponse(...ErrResp.parse(404), "User not found");
    }

    users[userIndex] = { id, name, email };

    return AppResponse<GetResponse>(users[userIndex]);
  }
  catch (error) {
    return AppResponse(...ErrResp.parse(500), error);
  }
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const { AppResponse } = apiLogger(request);

  try {
    //////////////////////////
    /// / Verify JWT Token ////
    //////////////////////////
    // const [_, err] = await guard(() => verifyNext(request));
    // if (err) return AppResponse(...ErrResp.parse(401), err);
    //////////////////////////

    const { userId } = await params;
    const id = Number.parseInt(userId, 10);

    if (Number.isNaN(id))
      return AppResponse(...ErrResp.parse(400), "Invalid user ID");

    const userIndex = users.findIndex(u => u.id === id);

    if (userIndex === -1) {
      return AppResponse(...ErrResp.parse(404), "User not found");
    }

    const deletedUser = users.splice(userIndex, 1)[0];

    return AppResponse({
      message: "User deleted successfully",
      user: deletedUser,
    });
  }
  catch (error) {
    return AppResponse(...ErrResp.parse(500), error);
  }
}
