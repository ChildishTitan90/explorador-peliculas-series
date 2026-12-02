import test from "node:test";
import assert from "node:assert/strict";
import { isAdministratorEmail } from "./auth.js";

test("reconoce el correo de administrador sin distinguir mayúsculas", () => {
  assert.equal(isAdministratorEmail("admin@cinepollis.com"), true);
  assert.equal(isAdministratorEmail(" Admin@Cinepollis.com "), true);
});

test("no marca como administrador otro correo o un valor inválido", () => {
  assert.equal(isAdministratorEmail("usuario@cinepollis.com"), false);
  assert.equal(isAdministratorEmail(null), false);
});
