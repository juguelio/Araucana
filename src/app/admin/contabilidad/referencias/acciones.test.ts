import {afterEach,expect,it,vi} from "vitest";
const deps=vi.hoisted(()=>({guard:vi.fn(),run:vi.fn()}));
vi.mock("@/lib/auth/admin",()=>({getCurrentAdminOrRedirect:deps.guard}));
vi.mock("@/lib/db/prisma",()=>({prisma:{}}));
vi.mock("@/lib/accounting/referencias/product-import",()=>({runImport:deps.run}));
import {simular,confirmar} from "./acciones";
afterEach(()=>vi.resetAllMocks());
it.each([simular,confirmar])("exige administración antes de procesar archivos en cada POST",async(action)=>{deps.guard.mockRejectedValue(new Error("denegado"));await expect(action(new FormData())).rejects.toThrow("denegado");expect(deps.run).not.toHaveBeenCalled();});
