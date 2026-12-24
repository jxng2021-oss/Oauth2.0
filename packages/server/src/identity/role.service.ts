import { AppError } from "../middleware/error.middleware.js";
import { roleRepository } from "./role.repository.js";
import { permissionRepository } from "./permission.repository.js";

export const roleService = {
    async create(applicationId: string, data: { name: string; description?: string }) {
        const existing = await roleRepository.findByName(applicationId, data.name);
        if (existing) {
            throw new AppError(409, "role_exists", `Role "${data.name}" already exists for this application`);
        }
        return roleRepository.create({ applicationId, name: data.name, description: data.description });
    },

    async update(id: string, applicationId: string, data: { name?: string; description?: string }) {
        if (data.name) {
            const existing = await roleRepository.findByName(applicationId, data.name);
            if (existing && existing.id !== id) {
                throw new AppError(409, "role_exists", `Role "${data.name}" already exists for this application`);
            }
        }
        return roleRepository.update(id, data);
    },

    // Archiving hides a role from "assign new" pickers/default lists but never revokes access
    // already granted — every user/group holding it keeps it, and it still resolves in
    // getEffectiveAccess. Reversible.
    async archive(id: string) {
        return roleRepository.archive(id);
    },

    async unarchive(id: string) {
        return roleRepository.unarchive(id);
    },

    async delete(id: string): Promise<void> {
        const [userCount, groupCount] = await Promise.all([
            roleRepository.countUserAssignments(id),
            roleRepository.countGroupAssignments(id),
        ]);

        if (userCount > 0 || groupCount > 0) {
            const parts: string[] = [];
            if (userCount > 0) parts.push(`${userCount} user${userCount === 1 ? "" : "s"}`);
            if (groupCount > 0) parts.push(`${groupCount} group${groupCount === 1 ? "" : "s"}`);
            throw new AppError(
                409,
                "role_in_use",
                `Still assigned to ${parts.join(" and ")} — remove those assignments first`
            );
        }

        await roleRepository.delete(id);
    },

    async attachPermission(roleId: string, applicationId: string, permissionId: string) {
        const permission = await permissionRepository.findById(permissionId);
        if (!permission || permission.applicationId !== applicationId) {
            throw new AppError(404, "permission_not_found", "Permission not found");
        }

        const existing = await roleRepository.findPermissionLink(roleId, permissionId);
        if (existing) {
            throw new AppError(409, "permission_already_attached", "This permission is already attached to the role");
        }

        return roleRepository.attachPermission(roleId, permissionId);
    },

    async detachPermission(roleId: string, applicationId: string, permissionId: string) {
        const permission = await permissionRepository.findById(permissionId);
        if (!permission || permission.applicationId !== applicationId) {
            throw new AppError(404, "permission_not_found", "Permission not found");
        }

        await roleRepository.detachPermission(roleId, permissionId);
    },
};
