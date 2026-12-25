import axios from "axios";
import { API_BASE_URL } from "../config/env";

const api = axios.create({
  baseURL: API_BASE_URL,
  withCredentials: true,
  timeout: 20_000,
});

api.interceptors.response.use(
  (response) => {
    const contentType = String(response.headers?.["content-type"] || "").toLowerCase();
    if (contentType.includes("text/html")) {
      return Promise.reject(new Error("Expected JSON, received HTML. The API route may be unavailable."));
    }
    return response;
  },
  (error) => Promise.reject(error),
);

export default api;