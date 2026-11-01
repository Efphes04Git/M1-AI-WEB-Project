# Sequence Diagram — click on “Log in”

This diagram describes the Mission 0 flow starting from
`LoginPageComponent.submit()`. It complies with the HTTP contract in
`API_CONTRACT.md`.

```mermaid
sequenceDiagram
    autonumber
    actor U as User
    participant LP as LoginPageComponent<br/>/login
    participant AS as AuthService
    participant HC as HttpClient
    participant AI as authInterceptor
    participant PX as Angular Proxy<br/>localhost:4200 → localhost:3000
    participant API as Express API<br/>POST /api/auth/login
    participant UM as Mongoose User model
    participant DB as MongoDB

    U->>LP: Click “Log in”
    LP->>LP: Read the reactive form<br/>email + password
    LP->>AS: login(email, password)
    AS->>HC: POST /api/auth/login<br/>body: { email, password }
    Note over AS,HC: Public route: no JWT required
    HC->>AI: Intercept the request
    AI->>AI: Read AuthService.token()
    Note over AI: No Authorization header<br/>for registration/login
    AI->>PX: Forward the request
    PX->>API: POST /api/auth/login
    API->>API: Normalize the email
    API->>UM: findOne({ email }).select("+passwordHash")
    UM->>DB: Find the user
    DB-->>UM: User + passwordHash<br/>or no result
    UM-->>API: User
    API->>UM: verifyPassword(password)
    UM-->>API: Password valid/invalid

    alt Valid credentials
        API->>API: Generate a JWT
        API-->>PX: 200 { token, user }
        PX-->>AI: HTTP 200 response
        AI-->>HC: Unchanged response
        HC-->>AS: AuthResponse
        AS->>AS: storeAuthentication(response)
        AS->>AS: localStorage.setItem("gpc_token", token)
        AS->>AS: token.set(token)<br/>currentUser.set(user)
        AS-->>LP: Observable completes successfully
        LP->>LP: router.navigateByUrl("/tracks")
        LP-->>U: Display the tracks page
        Note over LP,AI: Subsequent protected requests<br/>receive an Authorization header
    else Invalid credentials
        API-->>PX: 401 { message: "Incorrect credentials" }
        PX-->>AI: HTTP 401 response
        AI-->>HC: Unchanged response
        HC-->>AS: HTTP error
        AS-->>LP: Observable errors
        LP->>LP: error.set(message)
        LP-->>U: Display “Incorrect credentials”
    end
```

## Architecture notes

| Element | Responsibility |
|---|---|
| `LoginPageComponent` | Reads the form and triggers navigation or the error message. |
| `AuthService` | Centralizes authentication and updates the Signals and `localStorage`. |
| `HttpClient` + `authInterceptor` | Transport the request; the interceptor adds a JWT only when one exists. |
| `POST /api/auth/login` | Public route defined by `API_CONTRACT.md`, with `{email,password}` and a `200 {token,user}` response. |
| Mongoose + MongoDB | Find the user and enable verification of the hashed password. |

The `/api/users/me`, `/api/tracks`, and `/api/tracks/:id/audio` routes are
protected and require an `Authorization: Bearer <JWT>` header. The login route
must not log passwords or JWTs.
