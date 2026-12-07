import app from "./app.js";
import { closeDatabases, getPostgres } from "./databases.js";

// Validar el destino local antes de abrir el servidor.
getPostgres();

const port = Number(process.env.SERVER_PORT || 3001);
const server = app.listen(port, "127.0.0.1", (error) => {
  if (error) {
    console.error(error.code === "EADDRINUSE" ? "El puerto " + port + " ya está en uso. Usa el servidor que ya está abierto o elige otro SERVER_PORT." : "No se pudo iniciar el servidor local.");
    process.exitCode = 1;
    return;
  }
  console.log("Servidor Express de Cinepollis disponible en http://127.0.0.1:" + server.address().port);
});

let stopping = false;

function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close(async (error) => {
    if (error) {
      console.error("No se pudo cerrar correctamente el servidor.");
      process.exitCode = 1;
    }
    try {
      await closeDatabases();
    } catch {
      console.error("No se pudieron cerrar todas las conexiones de datos.");
      process.exitCode = 1;
    }
  });
  server.closeIdleConnections();
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
