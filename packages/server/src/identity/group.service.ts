import { AppError } from "../middleware/error.middleware.js";
import { groupRepository } from "./group.repository.js";
import { roleRepository } from "./role.repository.js";
import { prisma } from "../lib/prisma.js";

async function assertConsentedUser(applicationId: string, userId: string) {
    const consent = await prisma.userConsent.findUnique({ where: { userId_applicationId: { userId, applicationId } } });
    if (!consent) {
        throw new AppError(404, "user_not_found", "This user has no consent record for this application");
    }
}

export const groupService = {

    async create(applicationId: string, data: { name: string; description?: string }) {
        const existing = await groupRepository.findByName(applicationId, data.name);
        if (existing) {
            throw new AppError(409, "group_exists", `Group "${data.name}" already exists for this application`);
        }
        return groupRepository.create({ applicationId, name: data.name, description: data.description });
    },

    async update(id: string, applicationId: string, data: { name?: string; description?: string }) {
        if (data.name) {
            const existing = await groupRepository.findByName(applicationId, data.name);
            if (existing && existing.id !== id) {
                throw new AppError(409, "group_exists", `Group "${data.name}" already exists for this application`);
            }
        }
        return groupRepository.update(id, data);
    },

    async archive(id: string) {
        return groupRepository.archive(id);
    },

    async unarchive(id: string) {
        return groupRepository.unarchive(id);
    },

    // Blocked, not cascaded, while it still has members or role assignments — same rule as
    // Roles/Permissions (locked decision #4).
    async delete(id: string): Promise<void> {
        const [memberCount, roleCount] = await Promise.all([
            groupRepository.countMembers(id),
            groupRepository.countRoles(id),
        ]);

        if (memberCount > 0 || roleCount > 0) {
            const parts: string[] = [];
            if (memberCount > 0) parts.push(`${memberCount} member${memberCount === 1 ? "" : "s"}`);
            if (roleCount > 0) parts.push(`${roleCount} role${roleCount === 1 ? "" : "s"}`);
            throw new AppError(409, "group_in_use", `Still has ${parts.join(" and ")} — remove them first`);
        }

        await groupRepository.delete(id);
    },

    async addMember(groupId: string, applicationId: string, userId: string, addedBy?: string) {
        await assertConsentedUser(applicationId, userId);

        const existing = await groupRepository.findMember(groupId, userId);
        if (existing) {
            throw new AppError(409, "already_member", "This user is already a member of the group");
        }

        return groupRepository.addMember(groupId, userId, addedBy);
    },

    async removeMember(groupId: string, userId: string) {
        await groupRepository.removeMember(groupId, userId);
    },

    async addRole(groupId: string, applicationId: string, roleId: string, assignedBy?: string) {
        const role = await roleRepository.findById(roleId);
        if (!role || role.applicationId !== applicationId) {
            throw new AppError(404, "role_not_found", "Role not found");
        }

        const existing = await groupRepository.findRoleLink(groupId, roleId);
        if (existing) {
            throw new AppError(409, "role_already_assigned", "This role is already assigned to the group");
        }

        return groupRepository.addRole(groupId, roleId, assignedBy);
    },

    async removeRole(groupId: string, applicationId: string, roleId: string) {
        const role = await roleRepository.findById(roleId);
        if (!role || role.applicationId !== applicationId) {
            throw new AppError(404, "role_not_found", "Role not found");
        }

        await groupRepository.removeRole(groupId, roleId);
    },
};
