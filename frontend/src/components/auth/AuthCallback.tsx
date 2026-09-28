import { useEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { toast } from "@/components/ui/sonner";
import { useAuth } from "@/context/AuthContext";
import { api, errMsg } from "@/lib/api";

export const AuthCallback = () => {
  const { setUser } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const processed = useRef(false);

  useEffect(() => {
    if (processed.current) return;
    processed.current = true;
    const sid = new URLSearchParams(location.hash.slice(1)).get("session_id");
    api.post("/auth/google/session", { session_id: sid })
      .then(({ data }) => {
        setUser(data);
        navigate("/", { replace: true });
      })
      .catch((e) => {
        toast.error(errMsg(e));
        setUser(false);
        navigate("/login", { replace: true });
      });
  }, [location.hash, navigate, setUser]);

  return null;
};
