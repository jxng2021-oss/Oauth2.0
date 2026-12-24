import { prisma } from "../lib/prisma.js";

export interface EffectiveRole {
    id: string;
    name: string;
    isArchived: boolean;
    source: "direct" | "group";
    groupId?: string;
    groupName?: string;
}

export interface EffectiveAccess {
    roles: EffectiveRole[];
    permissions: string[];
}

// The core authorization-resolution algorithm — deliberately a plain, isolated function (no
// HTTP surface of its own) so a future SDK or ABAC/Organizations layer can call the exact same
// logic instead of re-deriving it, mirroring how security-policy.service.ts::evaluate() is
// structured. Archived roles are included: archiving only hides a role from "assign new"
// pickers, it never revokes access already granted (locked decision #1).
export const identityResolutionService = {
    async getEffectiveAccess(applicationId: string, userId: string): Promise<EffectiveAccess> {
        const [directRoleRows, groupMemberships] = await Promise.all([
            prisma.applicationUserRole.findMany({
                where: { applicationId, userId },
                include: { role: true },
            }),
            prisma.applicationGroupMember.findMany({
                where: { userId, group: { applicationId } },
                include: {
                    group: {
                        include: { roles: { include: { role: true } } },
                    },
                },
            }),
        ]);

        const roles = new Map<string, EffectiveRole>();

        for (const row of directRoleRows) {
            roles.set(row.role.id, {
                id: row.role.id,
                name: row.role.name,
                isArchived: row.role.isArchived,
                source: "direct",
            });
        }

        for (const membership of groupMemberships) {
            for (const groupRole of membership.group.roles) {
                // A role reachable both directly and via a group only counts once — direct
                // takes precedence in the returned label since it's already set.
                if (!roles.has(groupRole.role.id)) {
                    roles.set(groupRole.role.id, {
                        id: groupRole.role.id,
                        name: groupRole.role.name,
                        isArchived: groupRole.role.isArchived,
                        source: "group",
                        groupId: membership.group.id,
                        groupName: membership.group.name,
                    });
                }
            }
        }

        const roleIds = Array.from(roles.keys());

        const permissionRows =
            roleIds.length > 0
                ? await prisma.applicationRolePermission.findMany({
                      where: { roleId: { in: roleIds } },
                      include: { permission: { select: { key: true } } },
                  })
                : [];

        const permissions = Array.from(new Set(permissionRows.map((r) => r.permission.key))).sort();

        return { roles: Array.from(roles.values()), permissions };
    },
};
