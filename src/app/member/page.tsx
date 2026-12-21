import { resolveAccess } from "@/lib/auth/access";

import { MemberHome } from "./member-home";

type MemberPageProps = {
  searchParams: Promise<{ bypass?: string; rank?: string; status?: string }>;
};

export default async function MemberPage({ searchParams }: MemberPageProps) {
  const params = await searchParams;
  const access = await resolveAccess({
    allowBypassRole: "member",
    nextPath: "/member",
    requiredRole: "member",
    searchParams: params,
  });
  return <MemberHome access={access} params={params} />;
}
