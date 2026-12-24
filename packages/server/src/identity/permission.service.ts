import { AppError } from "../middleware/error.middleware.js";
import { permissionRepository } from "./permission.repository.js";

// lowercase snake_case "resource.action" — matches the examples in the spec (users.read,
// orders.refund) without being so strict it rejects reasonable real-world keys.
const KEY_PATTERN = /^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$/;

function splitKey(key: string): { resource: string; action: string } {
    const [resource, action] = key.split(".");
    return { resource, action };
}

export const permissionService = {
    async create(applicationId: string, data: { key: string; description?: string }) {
        if (!KEY_PATTERN.test(data.key)) {
            throw new AppError(
                400,
                "invalid_permission_key",
                'Permission key must look like "resource.action" (lowercase, e.g. "users.read")'
            );
        }

        const existing = await permissionRepository.findByKey(applicationId, data.key);
        if (existing) {
            throw new AppError(
                409,
                "permission_exists",
                `Permission "${data.key}" already exists for this application`
            );
        }

        const { resource, action } = splitKey(data.key);

        return permissionRepository.create({
            applicationId,
            key: data.key,
            resource,
            action,
            description: data.description,
        });
    },

    async update(id: string, data: { description?: string }) {
        return permissionRepository.update(id, data);
    },

    async delete(id: string): Promise<void> {
        const attachedCount = await permissionRepository.countRoleAttachments(id);

        if (attachedCount > 0) {
            throw new AppError(
                409,
                "permission_in_use",
                `Still attached to ${attachedCount} role${attachedCount === 1 ? "" : "s"} — remove it from ${attachedCount === 1 ? "that role" : "those roles"} first`
            );
        }

        await permissionRepository.delete(id);
    },
};
