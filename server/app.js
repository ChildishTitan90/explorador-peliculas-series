import express from "express";
import health from "./health.js";
import auth from "./auth.js";
import account from "./account.js";
import activity from "./activity.js";
import users from "./users.js";
import plans from "./plans.js";
import recommendations from "./recommendations.js";
import adminBackups from "./adminBackups.js";

const app = express();

app.disable("x-powered-by");
app.enable("case sensitive routing");
app.enable("strict routing");

// Los controladores conservan la validación del cuerpo y de la sesión.
app.all("/api/health", health);
app.all("/api/activity", activity);
app.all("/api/users/:action", users);
app.all("/api/plans/:action", plans);
app.all("/api/auth/:action", auth);
app.all("/api/admin/backups", adminBackups);
app.all("/api/account/:action", account);
app.all("/api/recommendations", recommendations);

app.use((request, response) => {
  response.status(404).json({ error: "Ruta no encontrada." });
});

app.use((error, request, response, next) => {
  if (response.headersSent) {
    next(error);
    return;
  }
  response.status(500).json({ error: "Error interno del servidor." });
});

export default app;
