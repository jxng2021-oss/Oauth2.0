You are working inside the AuthCore SDK repository.

Your task is to inspect the existing SDK architecture and implement the developer-facing server SDK functionality for application-scoped MFA management.

Do not redesign the entire SDK. Follow the existing folder structure, naming conventions, HTTP client abstractions, error-handling patterns, exports, TypeScript style, linting rules, and testing conventions already present in the repository.

The goal is to allow developers using AuthCore to expose backend routes such as:

```ts
import {
  createAuthCore,
  requireAuth,
  AuthCoreError,
} from "@authcore/sdk";

const authcore = createAuthCore({
  issuer: process.env.AUTHCORE_ISSUER!,
  applicationId: process.env.AUTHCORE_APPLICATION_ID!,
  clientId: process.env.AUTHCORE_CLIENT_ID!,
  clientSecret: process.env.AUTHCORE_CLIENT_SECRET!,
});

authRouter.get(
  "/mfa",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const status = await req.auth.mfa.getStatus();

      res.status(200).json(status);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  "/mfa/activation",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const result = await req.auth.mfa.beginActivation({
        preferredMethod: req.body.preferredMethod,
      });

      res.status(201).json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  "/mfa/activation/verify",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const result = await req.auth.mfa.verifyActivation({
        flowId: req.body.flowId,
        challengeId: req.body.challengeId,
        code: req.body.code,
      });

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.delete(
  "/mfa",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const result = await req.auth.mfa.disableForApplication();

      res.status(200).json(result);
    } catch (error) {
      next(error);
    }
  },
);
```

## Important product model

AuthCore has two separate concepts:

1. Global AuthCore MFA credentials
2. Application-scoped MFA usage and policy

A user's TOTP credential, recovery codes, verified email, and other authentication methods belong to the global AuthCore user.

A developer Application only determines whether MFA is disabled, optional, or required for access to that Application.

The server SDK functions being implemented here must operate on the authenticated user's relationship with the current Application.

They must not directly delete or disable the user's global AuthCore MFA credential.

For example:

* A user may already have AuthCore MFA enabled globally.
* A developer later enables MFA for their Application.
* The user should be able to verify their existing global MFA credential and activate its use for that Application.
* AuthCore must not create a duplicate TOTP credential unnecessarily.
* If the user disables MFA for an optional Application, only the Application-level preference should change.
* The global AuthCore MFA credential must remain active.
* If the Application requires MFA, the user must not be allowed to disable it for that Application.

## Scope

Only implement the exposed server SDK functionality developers will use.

Implement:

* TypeScript types
* MFA service/client methods
* authenticated request-context integration
* public exports
* SDK error propagation
* unit tests
* relevant type tests or compile tests
* concise SDK documentation or examples if the repository already contains documentation for SDK features

Do not implement:

* AuthCore backend database models
* AuthCore backend controllers or routes
* MFA email delivery
* TOTP generation or verification logic
* Redis security-flow storage
* React components
* browser SDK functions
* passkey SDK functions
* developer frontend pages
* developer backend application routes outside tests/examples
* global credential deletion APIs
* management APIs that accept an arbitrary user ID
* a new SDK architecture unrelated to the existing design

Assume that AuthCore's backend either already exposes or will expose the required MFA endpoints.

If exact backend endpoint paths already exist in the SDK or repository, use them.

If they do not exist, define the endpoint path constants in one clear location so they can be adjusted later. Do not spread hard-coded paths throughout the SDK.

## Required public API

The authenticated request context should expose:

```ts
req.auth.mfa.getStatus();

req.auth.mfa.beginActivation({
  preferredMethod: "TOTP",
});

req.auth.mfa.verifyActivation({
  flowId,
  challengeId,
  code,
});

req.auth.mfa.disableForApplication();
```

The exact capitalization of enum values should follow the repository's existing conventions. Prefer lowercase wire values such as `"totp"` if that is already the project convention.

The public API should conceptually support:

```ts
type AuthenticatedMfaApi = {
  getStatus(): Promise<MfaStatus>;

  beginActivation(
    input?: BeginMfaActivationInput,
  ): Promise<BeginMfaActivationResult>;

  verifyActivation(
    input: VerifyMfaActivationInput,
  ): Promise<VerifyMfaActivationResult>;

  disableForApplication(): Promise<DisableApplicationMfaResult>;
};
```

## Authentication-context requirement

The SDK must derive the user, Application, and OAuth Client context from the token verified by `requireAuth(authcore)`.

Do not require developers to pass:

```ts
userId
applicationId
oauthClientId
accessToken
```

into every MFA function.

Do not design this:

```ts
authcore.mfa.beginActivation({
  userId: req.body.userId,
});
```

That would allow developers to accidentally trust a user identifier supplied by an untrusted client.

The preferred design is:

```ts
req.auth.mfa.beginActivation();
```

The MFA API attached to `req.auth` must already be bound to the authenticated request context and access token.

Inspect how the SDK currently attaches authenticated user data and helper methods to the Express request.

Extend that existing mechanism rather than adding a separate incompatible middleware pattern.

## Required functions

### 1. `getStatus()`

Purpose:

Return the current authenticated user's MFA state for the current Application.

Example:

```ts
const status = await req.auth.mfa.getStatus();
```

Suggested return type:

```ts
export type MfaPolicy =
  | "disabled"
  | "optional"
  | "required";

export type MfaMethodType =
  | "totp"
  | "email"
  | "recovery_code";

export type MfaMethodSummary = {
  id: string;
  type: MfaMethodType;
  name?: string;
  createdAt?: string;
  lastUsedAt?: string | null;
};

export type MfaStatus = {
  applicationPolicy: MfaPolicy;
  available: boolean;

  globallyEnrolled: boolean;
  enabledForApplication: boolean;

  requiresEnrollment: boolean;
  requiresVerification: boolean;

  methods: MfaMethodSummary[];
};
```

The SDK should preserve additional backend fields where useful, but do not return untyped `any`.

The distinction between the following fields is essential:

```ts
globallyEnrolled
enabledForApplication
```

Example:

```json
{
  "applicationPolicy": "optional",
  "available": true,
  "globallyEnrolled": true,
  "enabledForApplication": false,
  "requiresEnrollment": false,
  "requiresVerification": true,
  "methods": [
    {
      "id": "mfa_123",
      "type": "totp",
      "name": "Authenticator app"
    }
  ]
}
```

This means the user already has a global AuthCore MFA credential but has not activated MFA usage for this Application.

### 2. `beginActivation()`

Purpose:

Start an Application-scoped MFA activation flow.

Example:

```ts
const result = await req.auth.mfa.beginActivation({
  preferredMethod: "totp",
});
```

Input:

```ts
export type BeginMfaActivationInput = {
  preferredMethod?: Exclude<
    MfaMethodType,
    "recovery_code"
  >;
};
```

AuthCore decides whether the user must:

* enroll a new global MFA method, or
* verify an existing global MFA method

The SDK must not force the developer to choose between separate low-level enrollment and verification endpoints.

Suggested result type:

```ts
export type MfaActivationNextStep =
  | "enroll"
  | "verify";

export type BeginMfaActivationResult = {
  flowId: string;
  challengeId?: string;
  enrollmentId?: string;

  method: Exclude<MfaMethodType, "recovery_code">;
  nextStep: MfaActivationNextStep;

  requiresEnrollment: boolean;
  requiresVerification: boolean;

  expiresAt: string;

  destination?: string;

  totp?: {
    otpauthUri: string;
    manualEntryKey?: string;
    qrCodeDataUrl?: string;
  };
};
```

For a user who already has global MFA:

```json
{
  "flowId": "sec_flow_123",
  "challengeId": "mfa_challenge_123",
  "method": "totp",
  "nextStep": "verify",
  "requiresEnrollment": false,
  "requiresVerification": true,
  "expiresAt": "2026-07-14T10:30:00+08:00"
}
```

For a user who needs new TOTP enrollment:

```json
{
  "flowId": "sec_flow_123",
  "enrollmentId": "mfa_enroll_123",
  "method": "totp",
  "nextStep": "enroll",
  "requiresEnrollment": true,
  "requiresVerification": false,
  "expiresAt": "2026-07-14T10:30:00+08:00",
  "totp": {
    "otpauthUri": "otpauth://totp/...",
    "manualEntryKey": "ABCD EFGH IJKL"
  }
}
```

Do not make all result fields required when they only apply to one branch.

Use a discriminated union if that better matches the existing SDK style.

For example:

```ts
export type BeginMfaActivationResult =
  | {
      nextStep: "verify";
      flowId: string;
      challengeId: string;
      method: "totp" | "email";
      requiresEnrollment: false;
      requiresVerification: true;
      expiresAt: string;
      destination?: string;
    }
  | {
      nextStep: "enroll";
      flowId: string;
      enrollmentId: string;
      method: "totp" | "email";
      requiresEnrollment: true;
      requiresVerification: false;
      expiresAt: string;
      destination?: string;
      totp?: {
        otpauthUri: string;
        manualEntryKey?: string;
        qrCodeDataUrl?: string;
      };
    };
```

Prefer the discriminated union if it improves developer type narrowing.

### 3. `verifyActivation()`

Purpose:

Complete either:

* verification of an existing global MFA credential, or
* verification of a newly enrolled MFA credential

Example:

```ts
const result = await req.auth.mfa.verifyActivation({
  flowId,
  challengeId,
  code,
});
```

The input should support either a challenge ID or enrollment ID, depending on how the backend API is designed.

Preferred discriminated input:

```ts
export type VerifyExistingMfaActivationInput = {
  type: "challenge";
  flowId: string;
  challengeId: string;
  code: string;
};

export type VerifyNewMfaEnrollmentInput = {
  type: "enrollment";
  flowId: string;
  enrollmentId: string;
  code: string;
};

export type VerifyMfaActivationInput =
  | VerifyExistingMfaActivationInput
  | VerifyNewMfaEnrollmentInput;
```

However, if the backend already exposes one identifier field, match the actual API instead of inventing a conflicting wire contract.

Suggested result:

```ts
export type VerifyMfaActivationResult = {
  enabledForApplication: true;
  globallyEnrolled: true;

  method: {
    id: string;
    type: "totp" | "email";
    name?: string;
    createdAt?: string;
  };

  recoveryCodes?: string[];
};
```

Recovery codes should only be present when AuthCore created a new global MFA credential.

They should not be returned when an existing credential was merely verified for another Application.

The SDK must not log, cache, or persist recovery codes.

### 4. `disableForApplication()`

Purpose:

Disable MFA usage for the current authenticated user in the current Application.

Example:

```ts
const result =
  await req.auth.mfa.disableForApplication();
```

Suggested result:

```ts
export type DisableApplicationMfaResult = {
  enabledForApplication: false;
  globallyEnrolled: boolean;
};
```

This operation must never imply that the user's global AuthCore MFA method was deleted.

The SDK should call only the Application-scoped disable endpoint.

Do not implement this as a global credential removal method.

If the backend returns an error because the Application policy is required, preserve the structured error:

```ts
{
  code: "MFA_REQUIRED_BY_APPLICATION";
  message: string;
}
```

The SDK should expose this through the normal `AuthCoreError` mechanism.

## Internal SDK structure

Inspect the current repository before making changes.

Use the closest equivalent existing pattern for services such as:

* user information
* sessions
* authorization
* management APIs
* authenticated request helpers
* token-bound API clients

A reasonable conceptual structure may be:

```text
src/
  auth/
    context.ts
    require-auth.ts
  mfa/
    mfa.types.ts
    mfa.client.ts
    authenticated-mfa.ts
    index.ts
  errors/
  http/
  index.ts
```

Do not force this exact structure if the repository already follows another consistent structure.

The important separation is:

1. Raw HTTP MFA client
2. Authenticated request-bound MFA wrapper
3. Public types
4. Public exports

### Raw HTTP client

Conceptually:

```ts
class MfaClient {
  constructor(
    private readonly http: AuthCoreHttpClient,
  ) {}

  getStatus(
    accessToken: string,
  ): Promise<MfaStatus> {
    // ...
  }

  beginActivation(
    accessToken: string,
    input?: BeginMfaActivationInput,
  ): Promise<BeginMfaActivationResult> {
    // ...
  }

  verifyActivation(
    accessToken: string,
    input: VerifyMfaActivationInput,
  ): Promise<VerifyMfaActivationResult> {
    // ...
  }

  disableForApplication(
    accessToken: string,
  ): Promise<DisableApplicationMfaResult> {
    // ...
  }
}
```

This raw client may accept an access token internally.

The public developer API attached to `req.auth` should not require the developer to supply it manually.

### Authenticated wrapper

Conceptually:

```ts
class AuthenticatedMfa {
  constructor(
    private readonly client: MfaClient,
    private readonly accessToken: string,
  ) {}

  getStatus() {
    return this.client.getStatus(
      this.accessToken,
    );
  }

  beginActivation(
    input?: BeginMfaActivationInput,
  ) {
    return this.client.beginActivation(
      this.accessToken,
      input,
    );
  }

  verifyActivation(
    input: VerifyMfaActivationInput,
  ) {
    return this.client.verifyActivation(
      this.accessToken,
      input,
    );
  }

  disableForApplication() {
    return this.client.disableForApplication(
      this.accessToken,
    );
  }
}
```

Use private fields, readonly properties, factories, closures, or plain objects according to the existing codebase style.

## Express request typing

Extend the SDK's existing request authentication type so TypeScript understands:

```ts
req.auth.mfa
```

Do not require application developers to manually declare module augmentation just for MFA if the SDK already provides Express request typing.

The authenticated context should include:

```ts
export type AuthenticatedRequestContext = {
  // Existing fields
  userId: string;
  applicationId: string;
  oauthClientId?: string;
  accessToken: string;

  // New functionality
  mfa: AuthenticatedMfaApi;
};
```

Do not expose the raw access token publicly if the current SDK intentionally hides it.

The conceptual example above does not require changing an existing security decision.

If the existing SDK calls the context something other than `req.auth`, preserve the current API unless the repository is already moving toward `req.auth`.

The final exposed developer experience must still support the requested pattern.

## HTTP behavior

Use the existing shared HTTP client.

Do not introduce a second fetch wrapper unless necessary.

The HTTP client should continue to handle:

* issuer/base URL normalization
* authorization header
* JSON serialization
* JSON parsing
* timeout behavior
* network errors
* non-2xx responses
* AuthCore error payload parsing
* request IDs or correlation IDs if already supported

Potential endpoint mapping:

```ts
GET    /sdk/security/mfa
POST   /sdk/security/mfa/activation
POST   /sdk/security/mfa/activation/verify
DELETE /sdk/security/mfa
```

These paths are examples only.

First search the repository for existing backend endpoint definitions, constants, documentation, tests, or previous MFA API references.

Use existing paths where available.

If no exact endpoint exists, add centralized constants such as:

```ts
const MFA_ENDPOINTS = {
  status: "/v1/security/mfa",
  activation: "/v1/security/mfa/activation",
  verifyActivation:
    "/v1/security/mfa/activation/verify",
} as const;
```

Do not scatter path strings across unrelated files.

## Error handling

All backend errors must use the SDK's existing `AuthCoreError` class or equivalent structured error.

Preserve fields such as:

```ts
code
message
statusCode
requestId
details
cause
```

where supported.

Expected error codes may include:

```ts
"MFA_NOT_ENABLED_FOR_APPLICATION"
"MFA_REQUIRED_BY_APPLICATION"
"MFA_ALREADY_ENABLED_FOR_APPLICATION"
"MFA_ACTIVATION_FLOW_EXPIRED"
"MFA_CHALLENGE_EXPIRED"
"MFA_CHALLENGE_NOT_FOUND"
"MFA_ENROLLMENT_NOT_FOUND"
"INVALID_MFA_CODE"
"MFA_ATTEMPTS_EXCEEDED"
"MFA_METHOD_NOT_AVAILABLE"
"EMAIL_VERIFICATION_REQUIRED"
"UNAUTHENTICATED"
"FORBIDDEN"
```

Do not hard-code special branching for every possible error unless the existing SDK uses error subclasses.

At minimum, ensure the backend's code, message, status, and details are preserved.

Example developer handling:

```ts
try {
  await req.auth.mfa.disableForApplication();
} catch (error) {
  if (
    error instanceof AuthCoreError &&
    error.code ===
      "MFA_REQUIRED_BY_APPLICATION"
  ) {
    // Application requires MFA.
  }

  throw error;
}
```

Do not return `null` or `false` for failed security operations.

Failures must reject with a structured error.

## Input validation

Follow the existing SDK validation strategy.

If the SDK already validates inputs before sending requests, validate:

* non-empty flow ID
* non-empty challenge or enrollment ID
* MFA code format
* allowed preferred method
* mutually exclusive challenge and enrollment inputs

Do not make the SDK more restrictive than the backend without a strong reason.

A TOTP or email code may commonly contain six digits, but avoid permanently hard-coding exactly six digits if AuthCore's backend supports other lengths.

A reasonable validation may be:

```ts
/^[0-9]{4,10}$/
```

or rely on backend validation if that matches the rest of the SDK.

Never log the MFA code.

## Security requirements

The implementation must follow these rules:

1. Do not accept a user ID from an untrusted request body.
2. Do not accept an Application ID from an untrusted request body.
3. Bind MFA operations to the verified authenticated context.
4. Do not expose global TOTP secrets after enrollment.
5. Do not store or log verification codes.
6. Do not store or log recovery codes.
7. Do not turn off global AuthCore MFA when disabling it for one Application.
8. Do not allow the SDK to bypass an Application's required MFA policy.
9. Do not convert backend authorization failures into successful SDK responses.
10. Do not expose client secrets or management credentials through `req.auth`.
11. Do not use `any` for public MFA types.
12. Do not silently swallow network or parsing failures.
13. Redact sensitive response fields from debug logs if the SDK has debug logging.
14. Avoid logging entire activation responses because they may include an `otpauthUri`, manual entry key, or recovery codes.
15. Ensure the server SDK remains safe for concurrent requests and does not store request access tokens in shared mutable global state.

## Public exports

Ensure developers can import the expected SDK entry points:

```ts
import {
  createAuthCore,
  requireAuth,
  AuthCoreError,
} from "@authcore/sdk";
```

Also export relevant MFA types from the package root where that matches the existing SDK convention:

```ts
import type {
  MfaStatus,
  MfaPolicy,
  MfaMethodType,
  BeginMfaActivationInput,
  BeginMfaActivationResult,
  VerifyMfaActivationInput,
  VerifyMfaActivationResult,
  DisableApplicationMfaResult,
} from "@authcore/sdk";
```

Do not require developers to import from unstable internal paths such as:

```ts
@authcore/sdk/dist/internal/mfa
```

Update package exports if necessary.

Ensure both runtime and type exports work in the build formats supported by the repository, such as ESM and CommonJS.

## Backward compatibility

Do not break current SDK initialization or authentication middleware.

Existing code such as:

```ts
const authcore = createAuthCore(config);

app.use(requireAuth(authcore));
```

must continue to function.

Only add `mfa` to the authenticated context.

Do not rename existing fields or alter current token-verification behavior.

## Tests

Add comprehensive tests using the repository's existing test runner and mocking approach.

At minimum, cover the following.

### Raw MFA client tests

1. `getStatus()` sends the correct authenticated GET request.
2. `beginActivation()` sends the correct POST body.
3. `beginActivation()` supports omitted input.
4. `verifyActivation()` sends challenge input correctly.
5. `verifyActivation()` sends enrollment input correctly if both modes are supported.
6. `disableForApplication()` sends the correct DELETE request.
7. Successful responses are typed and returned.
8. Error responses become `AuthCoreError`.
9. Backend error code and status are preserved.
10. Network failures follow the existing SDK error strategy.

### Authenticated context tests

1. `requireAuth(authcore)` attaches `req.auth.mfa`.
2. MFA functions use the verified request access token.
3. Developers are not required to pass `userId`.
4. Two concurrent requests do not share access tokens.
5. Existing authenticated-context fields remain unchanged.

### Type-level behavior

Verify that this compiles:

```ts
const status = await req.auth.mfa.getStatus();

if (status.applicationPolicy === "required") {
  // correctly narrowed
}
```

Verify that the `beginActivation()` result can be narrowed:

```ts
const result =
  await req.auth.mfa.beginActivation();

if (result.nextStep === "verify") {
  result.challengeId;
}

if (result.nextStep === "enroll") {
  result.enrollmentId;
}
```

Verify that invalid calls fail type checking where type-test infrastructure exists:

```ts
req.auth.mfa.verifyActivation({
  flowId: "flow",
  code: "123456",
});
```

The call above should not compile if either `challengeId` or `enrollmentId` is required.

### Sensitive-data tests

If logging or instrumentation exists, verify that the following are not emitted to logs:

* MFA code
* manual TOTP secret
* full `otpauthUri`
* recovery codes
* authorization header

## Documentation

If the repository contains README documentation or API references for server SDK features, add a concise MFA section.

Include an example equivalent to:

```ts
import express from "express";

import {
  createAuthCore,
  requireAuth,
  AuthCoreError,
} from "@authcore/sdk";

const authRouter = express.Router();

const authcore = createAuthCore({
  issuer: process.env.AUTHCORE_ISSUER!,
  applicationId:
    process.env.AUTHCORE_APPLICATION_ID!,
  clientId:
    process.env.AUTHCORE_CLIENT_ID!,
  clientSecret:
    process.env.AUTHCORE_CLIENT_SECRET!,
});

authRouter.get(
  "/mfa",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const status =
        await req.auth.mfa.getStatus();

      res.json(status);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  "/mfa/activation",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const activation =
        await req.auth.mfa.beginActivation({
          preferredMethod:
            req.body.preferredMethod,
        });

      res.status(201).json(activation);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.post(
  "/mfa/activation/verify",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const result =
        await req.auth.mfa.verifyActivation(
          req.body,
        );

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);

authRouter.delete(
  "/mfa",
  requireAuth(authcore),
  async (req, res, next) => {
    try {
      const result =
        await req.auth.mfa
          .disableForApplication();

      res.json(result);
    } catch (error) {
      next(error);
    }
  },
);
```

Document clearly:

* `disableForApplication()` only disables MFA usage for the current Application.
* It does not remove the user's global AuthCore MFA credential.
* It fails when the Application's MFA policy is required.
* `beginActivation()` automatically determines whether enrollment or verification is needed.
* MFA functions operate on the currently authenticated user.
* Developers must not accept a user ID from the frontend for these operations.

## Implementation process

Follow this sequence:

### Phase 1: Repository inspection

Inspect:

* package entry points
* SDK factory
* Express middleware
* authenticated request context
* HTTP client
* error classes
* existing feature clients
* tests
* exports
* tsconfig and build configuration

Document internally which patterns you are following before modifying code.

Do not create duplicate infrastructure.

### Phase 2: Types

Add all MFA public and internal types.

Use discriminated unions where they improve safe narrowing.

Avoid `any`, broad index signatures, and duplicated response definitions.

### Phase 3: HTTP client

Implement the raw MFA HTTP methods using the shared SDK HTTP client.

Centralize endpoint paths.

Ensure authorization is passed using the authenticated request token.

### Phase 4: Authenticated wrapper

Create the request-bound MFA API.

Attach it to the authenticated context produced by `requireAuth(authcore)`.

Ensure the token and request context are scoped to the individual request.

### Phase 5: Public exports

Expose the required runtime functions and MFA types through stable package entry points.

Update package export maps where required.

### Phase 6: Tests

Implement unit tests, middleware-context tests, error tests, concurrency tests, and type tests.

### Phase 7: Documentation

Add concise usage documentation following the existing project documentation structure.

### Phase 8: Verification

Run:

* formatter
* linter
* TypeScript compilation
* unit tests
* package build
* export/import smoke tests

Fix all relevant errors caused by the implementation.

## Final response requirements

After implementation, provide:

1. A concise summary of the SDK functionality added.
2. A list of files created or modified.
3. The final public functions and their signatures.
4. The endpoint paths used.
5. Any assumptions made about backend endpoint contracts.
6. Test results.
7. Any backend functionality still required before the SDK methods can work against a live AuthCore deployment.
8. Any compatibility or migration notes.

Do not claim the SDK works end-to-end against AuthCore unless the required backend endpoints exist and were actually tested.

Do not implement unrelated refactors or additional features.
