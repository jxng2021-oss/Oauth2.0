# AuthCore Internal Administration System (Phase 1)

## Overview

Implement a completely separate internal administration system for AuthCore. This system is **not** developer-facing and must never be exposed inside the AuthCore Console. It will eventually power a dedicated **Admin Application** used only by AuthCore staff to manage the entire platform.

This administration system is a completely separate authorization domain from future Workspace or Organization permissions. Never mix the two.

---

# General Architecture

There will eventually be four applications:

* Accounts (Developer Accounts)
* AuthCore Console (Developer Dashboard)
* OAuth Server (Authorization Server)
* Admin (Internal AuthCore Staff Portal)

The Admin application is only accessible to authorized AuthCore staff and manages the entire AuthCore platform.

---

# Remove Current Role System

The current User.role enum (USER / ADMIN) should eventually be removed.

Instead, every internal administrator receives one or more Admin Roles through a proper Role-Based Access Control (RBAC) system.

Never perform permission checks like:

if (user.role === "ADMIN")

Instead, every privileged action must check whether the authenticated user possesses the required permission.

Example:

hasPermission(user, "authcore.users.suspend")

This allows future expansion without rewriting authorization logic.

---

# Database Models

## AdminRole

Represents an internal AuthCore staff role.

Fields:

* id
* name (unique)
* description
* isSystem
* createdAt
* updatedAt

Relationships:

* Many Permissions
* Many Users

---

## AdminPermission

Represents a single permission that controls access to an AuthCore resource.

Fields:

* id
* name (unique)
* description
* category
* createdAt

Permission names should always begin with:

authcore.

Examples:

authcore.users.read

authcore.users.update

authcore.users.suspend

authcore.users.delete

authcore.workspaces.read

authcore.workspaces.update

authcore.workspaces.delete

authcore.applications.read

authcore.applications.update

authcore.applications.delete

authcore.oauth_clients.read

authcore.oauth_clients.update

authcore.oauth_clients.delete

authcore.audit_logs.read

authcore.analytics.read

authcore.signing_keys.rotate

authcore.api_keys.manage

authcore.system.update

authcore.email.send

authcore.admins.manage

---

## AdminPermissionCategory

Use an enum instead of free-form strings.

Categories:

USERS

WORKSPACES

APPLICATIONS

OAUTH_CLIENTS

AUDIT_LOGS

SECURITY

SIGNING_KEYS

API_KEYS

EMAIL

ANALYTICS

BILLING

SYSTEM

ADMINS

---

## AdminRolePermission

Many-to-many relationship between Roles and Permissions.

Fields:

* roleId
* permissionId

Composite primary key:

(roleId, permissionId)

---

## AdminUserRole

Many-to-many relationship between Users and Admin Roles.

Fields:

* userId
* roleId
* assignedBy
* assignedAt

Composite primary key:

(userId, roleId)

A user may have multiple internal roles.

---

# Default System Roles

Automatically create the following system roles.

## SUPER_ADMIN

Has every permission.

Used only for platform owners.

---

## SECURITY_ADMIN

Permissions include:

* authcore.users.*
* authcore.audit_logs.*
* authcore.security.*
* authcore.sessions.*
* authcore.signing_keys.*

Responsible for platform security.

---

## SUPPORT_ADMIN

Permissions include:

* Read users
* Update users
* Suspend users
* Revoke sessions
* Send emails
* View audit logs

Cannot:

* Delete users
* Manage administrators
* Change billing
* Modify system configuration

---

## PLATFORM_ADMIN

Permissions include:

* Applications
* OAuth Clients
* Workspaces
* System Configuration
* Platform Analytics

---

## READ_ONLY_ADMIN

Read-only access across the platform.

Useful for auditors.

---

# Permission Checks

Every administrative action must require permission verification.

Examples:

Suspend User

Delete Workspace

Rotate Signing Keys

Delete OAuth Client

Modify Platform Settings

View Audit Logs

Assign Admin Roles

Everything must use permission-based authorization instead of role comparisons.

---

# Internal Audit Logging

Every action performed inside the Admin application must generate an audit log.

Examples:

Admin Login

Admin Logout

Role Assigned

Role Removed

Permission Updated

User Suspended

User Unsuspended

User Deleted

Sessions Revoked

Workspace Deleted

OAuth Client Deleted

Application Disabled

Signing Key Rotated

System Setting Updated

Email Sent

Admin Created

Admin Removed

Every log should include:

* Event
* Timestamp
* Administrator
* Target Resource
* IP Address
* User Agent
* Outcome (Success / Failure)

---

# Future Admin Application

The Admin application should be a completely separate application from AuthCore Console.

Technology stack should match AuthCore Console exactly.

Use:

* Next.js
* TypeScript
* React
* Tailwind CSS
* Same authentication/session system
* Same component architecture
* Same routing conventions
* Same theming system
* Same design language
* Same UI patterns

The goal is for both applications to feel like they belong to the same product family while serving different audiences.

Developers should never have access to this application.

Only authenticated AuthCore administrators with valid internal permissions may access it.

---

# Planned Admin Sidebar

Dashboard

────────────────

Users

Applications

OAuth Clients

Workspaces

────────────────

Audit Logs

Security Events

Sessions

────────────────

Signing Keys

API Keys

Emails

Background Jobs

────────────────

Analytics

System Health

Settings

Administrators

---

# User Details Page

Each AuthCore user should expose:

Overview

* Name
* Email
* Username
* Email Verification
* Created Date
* Last Login

Security

* MFA Status
* Passkeys
* Password Last Changed
* Failed Login Attempts
* Locked Until

Sessions

* Active Sessions
* Session Revocation

Applications

* Applications Authorized
* OAuth Consents

Workspace Ownership

* Owned Workspaces
* Memberships

Moderation Actions

* Suspend User
* Unsuspend User
* Force Password Reset
* Require Email Verification
* Revoke Sessions
* Delete User

---

# Important Separation

This administration system is **only** for internal AuthCore platform management.

Future Workspace Roles & Permissions for developers must be implemented as an entirely separate authorization system using a different permission namespace (e.g. workspace.*).

Never reuse AuthCore internal permissions inside the developer-facing Console.

Similarly, application-level authorization for developers' own users is outside the scope of this system and should remain separate.
