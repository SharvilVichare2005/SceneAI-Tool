"use client";
import { useAuth } from "@/context/AuthContext";
import { Landing } from "@/components/Landing";
import Workspace from "@/components/Workspace";
export default function Home() {
  const { user } = useAuth();
  return user ? <Workspace /> : <Landing />;
}
