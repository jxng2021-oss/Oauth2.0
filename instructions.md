I want you to redesign and refactor the OAuth Client details page. The current page is technically functional, but the visual hierarchy, spacing, information density, grouping, and overall polish are poor.

Do not only make superficial CSS changes. Inspect the existing implementation, understand the component structure and data flow, then improve the page comprehensively while preserving all existing functionality.

## Main objective

Redesign the OAuth Client details page so it feels like a polished production developer dashboard similar in quality to modern products such as Clerk, WorkOS, Stripe, Vercel, Linear, or Auth0, without directly copying any of them.

The design should feel:

- Clean
- Professional
- Developer-focused
- Compact but not cramped
- Easy to scan
- Visually consistent with the rest of AuthCore
- Suitable for both light and dark themes
- Responsive across desktop, tablet, and mobile

## Problems with the current page

The current implementation has several issues:

1. The page is too wide and visually empty.
2. Cards are oversized relative to the amount of content.
3. Information is split into many disconnected boxes without a strong hierarchy.
4. Labels and values are too far apart.
5. The two-column layout feels unbalanced.
6. The page lacks a proper header and clear primary actions.
7. Important information such as the client ID, redirect URIs, scopes, grant types, and security settings is difficult to scan.
8. Pills and badges are overused and visually inconsistent.
9. The danger zone dominates too much horizontal space.
10. The credentials section does not feel sufficiently secure or deliberate.
11. The page looks like a collection of generic cards rather than one cohesive configuration interface.
12. The nested sidebar and the content area do not feel visually connected.
13. There is too much unused whitespace between fields.
14. The current design does not clearly separate editable configuration from read-only metadata.
15. “Coming soon” items such as DPoP and mTLS add clutter to the main configuration view.

## Required redesign

### 1. Create a stronger page header

At the top of the content area, create a proper OAuth client header containing:

- Back navigation to OAuth Clients
- Client icon
- Client name
- Short subtitle, for example:
  “Web application · Confidential client”
- Enabled/Disabled status badge
- Primary action button: “Edit client”
- Secondary overflow menu for actions such as disable, delete, or regenerate credentials

Do not place the status badge in a random corner disconnected from the title.

The header should clearly establish what resource the developer is viewing.

### 2. Use a constrained content width

Do not stretch the content across the entire screen.

Use a centered content container with a sensible maximum width, approximately 1100–1280px depending on the project’s design system.

The page should still use available space well, but fields should not have enormous distances between their labels and values.

### 3. Replace the current card grid with clearer sections

Use a more cohesive layout.

Recommended structure:

#### Overview
Show concise client metadata:

- Application type
- Client type
- Status
- Created date
- Last updated date

This can be a compact definition list or metadata row rather than a large card.

#### Credentials
Show:

- Client ID
- Client secret state
- Copy action
- Reveal action only if supported securely
- Rotate secret action
- Last rotated timestamp, if available

Treat the client secret as a sensitive credential.

Use clear warning copy explaining that rotating the secret invalidates the previous secret after the platform’s defined behavior.

Do not visually expose the secret by default.

#### OAuth configuration
Group these together:

- Redirect URIs
- Allowed scopes
- Grant types
- Response types
- Token endpoint authentication method
- PKCE requirement

Redirect URIs should be displayed as a clean list, not as one oversized disabled input.

Each URI row should support:

- Copy
- Edit
- Remove, where permitted

Include an “Add redirect URI” action when editing is supported.

Scopes, grants, and response types can use compact tags, but avoid excessive pill styling.

#### Token and security settings
Group:

- Access token lifetime
- Refresh token lifetime
- Refresh token rotation
- PKCE
- Token endpoint authentication method

Use clear values such as:

- “15 minutes”
- “30 days”
- “Required”
- “Enabled”
- “client_secret_basic”

Do not show “Platform default” without allowing the user to understand what that default currently means. Display something like:

“15 minutes — platform default”

If the data is unavailable, keep the existing value but improve its presentation.

Move experimental or unavailable capabilities such as DPoP and mTLS into a separate “Advanced security” or “Upcoming features” area, preferably collapsed or de-emphasized.

### 4. Improve information density

Use compact rows with consistent alignment.

For configuration sections:

- Place the label on the left
- Place the current value and action on the right
- Use subtle dividers
- Keep row heights consistent
- Avoid giant empty cards

A section should usually have:

- Section title
- Optional one-line description
- Compact configuration rows
- One edit action at section level

Avoid placing a separate Edit button on every small card unless necessary.

### 5. Improve the danger zone

The danger zone should be clearly separated near the bottom of the page, but should not visually overpower the rest of the screen.

Use a contained red-tinted border or subtle background.

Include two distinct actions:

#### Disable OAuth client
Description:
“Temporarily prevents new authorization and token requests. This action can be reversed.”

Button:
“Disable client”

#### Delete OAuth client
Description:
“Permanently deletes this OAuth client and its configuration. This action cannot be undone.”

Button:
“Delete client”

Require confirmation dialogs.

For deletion, require the user to type the client name before confirming.

Do not place destructive actions in the normal primary action hierarchy.

### 6. Improve badges and status styling

Use badges only where they provide meaningful status:

- Enabled
- Disabled
- Confidential
- Public
- Required
- Optional
- Coming soon

Do not use badges for every ordinary value.

For example, “Web” can be plain text with an icon instead of a pill.

Ensure semantic colors:

- Green for enabled or secure states
- Amber for warnings
- Red for destructive or invalid states
- Neutral gray for metadata
- Blue or brand accent for primary actions

### 7. Improve typography and spacing

Establish a strong typography hierarchy:

- Page title
- Resource subtitle
- Section title
- Section description
- Field label
- Field value
- Supporting text

Use consistent spacing tokens from the project’s existing design system.

Avoid arbitrary pixel values when reusable spacing variables or utility classes already exist.

The visual density should resemble a serious administrative dashboard, not a marketing page.

### 8. Improve responsive behavior

On smaller screens:

- Collapse the two-column layout into one column
- Keep sensitive values copyable
- Prevent long client IDs and redirect URIs from overflowing
- Use truncation with tooltips where appropriate
- Allow sections and rows to stack cleanly
- Ensure action buttons remain usable
- Avoid horizontal page scrolling

### 9. Preserve all current behavior

Do not break:

- Client ID copying
- Secret rotation
- Status display
- Client editing
- Redirect URI management
- Scope configuration
- Grant type configuration
- Token settings
- Disable behavior
- Delete behavior
- Navigation
- Existing API calls
- Existing authorization checks
- Existing loading, error, and empty states

Do not replace real backend data with hardcoded mock data.

### 10. Inspect and reuse the existing design system

Before editing:

1. Locate the OAuth Client details route and all components it uses.
2. Locate shared components such as:
   - Button
   - Card
   - Badge
   - Dialog
   - Dropdown menu
   - Tooltip
   - Copy button
   - Input
   - Select
   - Tabs
   - Skeleton
3. Locate design tokens, typography styles, spacing rules, and theme variables.
4. Reuse shared components instead of introducing duplicate implementations.
5. Check nearby AuthCore pages and keep the redesign visually consistent.

If the current shared components are inadequate, improve them carefully in a reusable way without causing regressions elsewhere.

## Suggested page structure

Use this as the default structure unless the existing architecture suggests a better implementation:

OAuth Client Header

Overview

Credentials

OAuth Configuration

Token & Security

Advanced Security

Danger Zone

Tabs are optional. Only introduce tabs if the page remains too long after improving density.

A possible tab structure is:

- General
- OAuth
- Security
- Advanced

However, prefer a strong single-page layout if all important information remains easy to scan.

## Interaction requirements

- Add hover and focus states to interactive controls.
- Use tooltips for copy icons and technical values.
- Show a brief success state after copying.
- Show loading states while saving or rotating credentials.
- Disable actions while a request is in progress.
- Display actionable error messages.
- Use confirmation dialogs for sensitive changes.
- Ensure keyboard accessibility.
- Preserve visible focus indicators.
- Add appropriate aria-labels to icon-only buttons.

## Code quality requirements

- Use TypeScript properly.
- Avoid `any` unless absolutely necessary.
- Keep components reasonably small.
- Extract repeated configuration row patterns into reusable components.
- Do not over-engineer the solution.
- Do not rewrite unrelated parts of the application.
- Avoid introducing a completely new styling framework.
- Follow the project’s existing naming and folder conventions.
- Run the relevant linting, type-checking, and tests.
- Fix any errors caused by the changes.

## Deliverables

Implement the redesign directly.

After implementation, provide a report containing:

1. Files changed
2. Components created or refactored
3. Main UX improvements
4. Existing functionality preserved
5. Responsive behavior implemented
6. Accessibility improvements
7. Any backend limitations that prevented a UI improvement
8. Lint, type-check, build, and test results

Do not stop after writing a plan. Inspect the codebase, implement the redesign, validate it, and report the result.