// The model providers OpenCode calls with one key, from models.dev's catalog of 2026-12-06
// (scripts/opencode-providers.mjs): where each is served, for the agent's sandbox, and where its key
// is tested. OpenCode's own catalog gives their models, prices and limits.

export interface Provider {
	name: string;
	host: string;
	/** What answers 401 to a bad key sent as a bearer token: how "connect provider" tests a key. */
	check?: string;
}

export const PROVIDERS: Record<string, Provider> = {
	"302ai": {
		name: "302.AI",
		host: "api.302.ai",
		check: "https://api.302.ai/v1/models",
	},
	abacus: {
		name: "Abacus",
		host: "routellm.abacus.ai",
		check: "https://routellm.abacus.ai/v1/models",
	},
	abliteratedllm: {
		name: "AbliteratedLLM",
		host: "api.abliteratedllm.dev",
		check: "https://api.abliteratedllm.dev/v1/models",
	},
	"abliteration-ai": {
		name: "abliteration.ai",
		host: "api.abliteration.ai",
		check: "https://api.abliteration.ai/v1/models",
	},
	above: {
		name: "above.dev",
		host: "api.above.dev",
		check: "https://api.above.dev/v1/models",
	},
	adaption: {
		name: "Adaption",
		host: "api.prod.adaptionlabs.ai",
		check: "https://api.prod.adaptionlabs.ai/api/v1/models",
	},
	adzuki: {
		name: "Adzuki AI",
		host: "adzukiai.com",
		check: "https://adzukiai.com/v1/models",
	},
	agentrouter: {
		name: "AgentRouter",
		host: "agentrouter.org",
		check: "https://agentrouter.org/v1/models",
	},
	agnes: {
		name: "Agnes AI",
		host: "apihub.agnes-ai.com",
		check: "https://apihub.agnes-ai.com/v1/models",
	},
	"ai-router": {
		name: "AI-ROUTER",
		host: "api.ai-router.dev",
		check: "https://api.ai-router.dev/v1/models",
	},
	aiand: {
		name: "ai&",
		host: "api.aiand.com",
		check: "https://api.aiand.com/v1/models",
	},
	aigrow: {
		name: "AIGROW",
		host: "aigrow.gg",
		check: "https://aigrow.gg/v1/models",
	},
	aimlapi: {
		name: "AI/ML API",
		host: "api.aimlapi.com",
		check: "https://api.aimlapi.com/v1/models",
	},
	ainetcafe: {
		name: "ainetcafe",
		host: "microquickjs.com",
		check: "https://microquickjs.com/v1/models",
	},
	aipg: {
		name: "AI Power Grid",
		host: "api.aipowergrid.io",
		check: "https://api.aipowergrid.io/v1/models",
	},
	aistupidlevel: {
		name: "AI Stupid Level",
		host: "aistupidlevel.info",
		check: "https://aistupidlevel.info/v1/models",
	},
	aixy: {
		name: "Aixy",
		host: "api.aixy-gateway.com",
		check: "https://api.aixy-gateway.com/v1/models",
	},
	"aki-io": {
		name: "AKI.IO",
		host: "aki.io",
		check: "https://aki.io/openai/v1/models",
	},
	alibaba: {
		name: "Alibaba",
		host: "dashscope-intl.aliyuncs.com",
		check: "https://dashscope-intl.aliyuncs.com/compatible-mode/v1/models",
	},
	"alibaba-cn": {
		name: "Alibaba (China)",
		host: "dashscope.aliyuncs.com",
		check: "https://dashscope.aliyuncs.com/compatible-mode/v1/models",
	},
	"alibaba-coding-plan": {
		name: "Alibaba Coding Plan",
		host: "coding-intl.dashscope.aliyuncs.com",
		check: "https://coding-intl.dashscope.aliyuncs.com/v1/models",
	},
	"alibaba-coding-plan-cn": {
		name: "Alibaba Coding Plan (China)",
		host: "coding.dashscope.aliyuncs.com",
		check: "https://coding.dashscope.aliyuncs.com/v1/models",
	},
	"alibaba-token-plan": {
		name: "Alibaba Token Plan",
		host: "token-plan.maas.qwencloudapi.com",
		check: "https://token-plan.maas.qwencloudapi.com/compatible-mode/v1/models",
	},
	"alibaba-token-plan-cn": {
		name: "Alibaba Token Plan (China)",
		host: "token-plan.maas.qianwenaiapi.com",
		check: "https://token-plan.maas.qianwenaiapi.com/compatible-mode/v1/models",
	},
	ambient: {
		name: "Ambient",
		host: "api.ambient.xyz",
		check: "https://api.ambient.xyz/v1/models",
	},
	amd: {
		name: "AMD Token Factory (China)",
		host: "developer.amd.com.cn",
		check: "https://developer.amd.com.cn/radeon/api/v1/models",
	},
	"amd-tokenlab": {
		name: "AMD Token Lab (Global)",
		host: "api.tokenlab.amd.com",
		check: "https://api.tokenlab.amd.com/v1/models",
	},
	anonrouter: {
		name: "AnonRouter",
		host: "api.anonrouter.ai",
		check: "https://api.anonrouter.ai/v1/models",
	},
	anthropic: { name: "Anthropic", host: "api.anthropic.com" },
	anyapi: {
		name: "AnyAPI",
		host: "api.anyapi.ai",
		check: "https://api.anyapi.ai/v1/models",
	},
	apiko: {
		name: "APIKO",
		host: "api.apiko.app",
		check: "https://api.apiko.app/v1/models",
	},
	arcee: {
		name: "Arcee",
		host: "api.arcee.ai",
		check: "https://api.arcee.ai/api/v1/models",
	},
	"atomic-chat": {
		name: "Atomic Chat",
		host: "127.0.0.1",
		check: "http://127.0.0.1:1337/v1/models",
	},
	augure: {
		name: "Augure",
		host: "api.augureai.ca",
		check: "https://api.augureai.ca/v1/models",
	},
	auriko: {
		name: "Auriko",
		host: "api.auriko.ai",
		check: "https://api.auriko.ai/v1/models",
	},
	bailing: {
		name: "Bailing",
		host: "api.ant-ling.com",
		check: "https://api.ant-ling.com/v1/models",
	},
	baseten: {
		name: "Baseten",
		host: "inference.baseten.co",
		check: "https://inference.baseten.co/v1/models",
	},
	bee: {
		name: "Bee by HEOSSI",
		host: "api.bee.heossi.com",
		check: "https://api.bee.heossi.com/bee/models",
	},
	berget: {
		name: "Berget.AI",
		host: "api.berget.ai",
		check: "https://api.berget.ai/v1/models",
	},
	blueclaw: {
		name: "Blue Claw",
		host: "openai.blueclaw.network",
		check: "https://openai.blueclaw.network/v1/models",
	},
	bothub: {
		name: "Bothub",
		host: "openai.bothub.ru",
		check: "https://openai.bothub.ru/v1/models",
	},
	boundless: {
		name: "Boundless",
		host: "api.inference.boundless.network",
		check: "https://api.inference.boundless.network/v1/models",
	},
	bumo: {
		name: "Bumo Router",
		host: "router.bumo.ai",
		check: "https://router.bumo.ai/v1/models",
	},
	byteplus: {
		name: "BytePlus ModelArk",
		host: "ark.ap-southeast.bytepluses.com",
		check: "https://ark.ap-southeast.bytepluses.com/api/v3/models",
	},
	cedarllm: {
		name: "CedarLLM",
		host: "api.cedarllm.com",
		check: "https://api.cedarllm.com/v1/models",
	},
	cerebras: {
		name: "Cerebras",
		host: "api.cerebras.ai",
		check: "https://api.cerebras.ai/v1/models",
	},
	cheapaimodel: {
		name: "cheapaimodel",
		host: "api.cheapaimodel.ai",
		check: "https://api.cheapaimodel.ai/v1/models",
	},
	"cheapest-token": {
		name: "CheapestToken",
		host: "api.cheapest-token.com",
		check: "https://api.cheapest-token.com/v1/models",
	},
	cheapllm: {
		name: "cheapllm.shop",
		host: "cheapllm.shop",
		check: "https://cheapllm.shop/v1/models",
	},
	chutes: {
		name: "Chutes",
		host: "llm.chutes.ai",
		check: "https://llm.chutes.ai/v1/models",
	},
	claudinio: {
		name: "Claudinio",
		host: "api.claudin.io",
		check: "https://api.claudin.io/v1/models",
	},
	"cline-pass": {
		name: "ClinePass",
		host: "api.cline.bot",
		check: "https://api.cline.bot/api/v1/models",
	},
	cloudcode: {
		name: "CloudCode.ONE",
		host: "api.cloudcode.one",
		check: "https://api.cloudcode.one/v1/models",
	},
	"cloudferro-sherlock": {
		name: "CloudFerro Sherlock",
		host: "api-sherlock.cloudferro.com",
		check: "https://api-sherlock.cloudferro.com/openai/v1/models",
	},
	cohere: { name: "Cohere", host: "api.cohere.com" },
	commandcode: {
		name: "CommandCode",
		host: "api.commandcode.ai",
		check: "https://api.commandcode.ai/provider/v1/models",
	},
	concentrate: { name: "Concentrate", host: "api.concentrate.ai" },
	"confidential-ai": {
		name: "Confidential AI",
		host: "api.confidential.ai",
		check: "https://api.confidential.ai/v1/models",
	},
	coralbricks: {
		name: "CoralBricks",
		host: "inference.coralbricks.ai",
		check: "https://inference.coralbricks.ai/v1/models",
	},
	cortecs: {
		name: "Cortecs",
		host: "api.cortecs.ai",
		check: "https://api.cortecs.ai/v1/models",
	},
	crossmodel: {
		name: "CrossModel",
		host: "api.crossmodel.ai",
		check: "https://api.crossmodel.ai/v1/models",
	},
	crusoe: {
		name: "Crusoe",
		host: "api.inference.crusoecloud.com",
		check: "https://api.inference.crusoecloud.com/v1/models",
	},
	daoxe: {
		name: "DaoXE",
		host: "daoxe.com",
		check: "https://daoxe.com/v1/models",
	},
	deepinfra: {
		name: "Deep Infra",
		host: "api.deepinfra.com",
		check: "https://api.deepinfra.com/v1/openai/models",
	},
	deepseek: {
		name: "DeepSeek",
		host: "api.deepseek.com",
		check: "https://api.deepseek.com/models",
	},
	digitalocean: {
		name: "DigitalOcean",
		host: "inference.do-ai.run",
		check: "https://inference.do-ai.run/v1/models",
	},
	dinference: {
		name: "DInference",
		host: "api.dinference.com",
		check: "https://api.dinference.com/v1/models",
	},
	dothoosh: {
		name: "DotHoosh",
		host: "gateway.dothoosh.com",
		check: "https://gateway.dothoosh.com/v1/models",
	},
	doubleword: {
		name: "Doubleword",
		host: "api.doubleword.ai",
		check: "https://api.doubleword.ai/v1/models",
	},
	drun: {
		name: "D.Run (China)",
		host: "chat.d.run",
		check: "https://chat.d.run/v1/models",
	},
	ebcloud: {
		name: "EBCloud",
		host: "maas-api.ebcloud.com",
		check: "https://maas-api.ebcloud.com/v1/models",
	},
	echo: {
		name: "Echo",
		host: "echo.tracerml.ai",
		check: "https://echo.tracerml.ai/v1/models",
	},
	edenai: {
		name: "Eden AI",
		host: "api.edenai.run",
		check: "https://api.edenai.run/v3/models",
	},
	empiriolabs: {
		name: "EmpirioLabs AI",
		host: "api.empiriolabs.ai",
		check: "https://api.empiriolabs.ai/v1/models",
	},
	engy: {
		name: "engy",
		host: "api.engy.ai",
		check: "https://api.engy.ai/v1/models",
	},
	entrim: {
		name: "Entrim",
		host: "api.entrim.ai",
		check: "https://api.entrim.ai/v1/models",
	},
	evroc: {
		name: "evroc",
		host: "models.think.evroc.com",
		check: "https://models.think.evroc.com/v1/models",
	},
	ezkielyna: {
		name: "Ezkielyna",
		host: "api.ezkielyna.store",
		check: "https://api.ezkielyna.store/v1/models",
	},
	fastrouter: {
		name: "FastRouter",
		host: "go.fastrouter.ai",
		check: "https://go.fastrouter.ai/api/v1/models",
	},
	fiftyx: {
		name: "50X",
		host: "api.ai.50x.energy",
		check: "https://api.ai.50x.energy/v1/models",
	},
	"fireworks-ai": {
		name: "Fireworks AI",
		host: "api.fireworks.ai",
		check: "https://api.fireworks.ai/inference/v1/models",
	},
	fortytwo: {
		name: "Fortytwo",
		host: "api.fortytwo.network",
		check: "https://api.fortytwo.network/v1/models",
	},
	freemodel: { name: "FreeModel", host: "cc.freemodel.dev" },
	frequency: {
		name: "Frequency",
		host: "llm.scalefrequency.com",
		check: "https://llm.scalefrequency.com/v2/models",
	},
	friendli: {
		name: "Friendli",
		host: "api.friendli.ai",
		check: "https://api.friendli.ai/serverless/v1/models",
	},
	frogbot: {
		name: "FrogBot",
		host: "app.frogbot.ai",
		check: "https://app.frogbot.ai/api/v1/models",
	},
	gisoo: {
		name: "Gisoo",
		host: "gisoo.pro",
		check: "https://gisoo.pro/api/v1/models",
	},
	gmicloud: {
		name: "GMI Cloud",
		host: "api.gmi-serving.com",
		check: "https://api.gmi-serving.com/v1/models",
	},
	google: { name: "Google", host: "generativelanguage.googleapis.com" },
	graphn: {
		name: "GraphN",
		host: "model.graphn.ai",
		check: "https://model.graphn.ai/v1/models",
	},
	greenpt: {
		name: "GreenPT",
		host: "api.greenpt.ai",
		check: "https://api.greenpt.ai/v1/models",
	},
	groq: {
		name: "Groq",
		host: "api.groq.com",
		check: "https://api.groq.com/openai/v1/models",
	},
	helicone: {
		name: "Helicone",
		host: "ai-gateway.helicone.ai",
		check: "https://ai-gateway.helicone.ai/v1/models",
	},
	hetzner: {
		name: "Hetzner",
		host: "inference.hetzner.com",
		check: "https://inference.hetzner.com/v1/models",
	},
	hopper: {
		name: "Hopper",
		host: "api.withhopper.com",
		check: "https://api.withhopper.com/v1/models",
	},
	"hostinger-router": {
		name: "Hostinger Router",
		host: "router.hostinger.com",
		check: "https://router.hostinger.com/v1/models",
	},
	"hpc-ai": {
		name: "HPC-AI",
		host: "api.hpc-ai.com",
		check: "https://api.hpc-ai.com/inference/v1/models",
	},
	"huawei-maas": {
		name: "Huawei Cloud MAAS",
		host: "api.modelarts-maas.com",
		check: "https://api.modelarts-maas.com/openai/v1/models",
	},
	hubris: {
		name: "Hubris",
		host: "api.hubris.pw",
		check: "https://api.hubris.pw/v1/models",
	},
	huggingface: {
		name: "Hugging Face",
		host: "router.huggingface.co",
		check: "https://router.huggingface.co/v1/models",
	},
	humain: {
		name: "HUMAIN",
		host: "api.node.humainaic.com",
		check: "https://api.node.humainaic.com/v1/models",
	},
	hyper: {
		name: "Charm Hyper",
		host: "hyper.charm.land",
		check: "https://hyper.charm.land/v1/models",
	},
	impossibl: {
		name: "Impossibl",
		host: "api.impossibl.com",
		check: "https://api.impossibl.com/v1/models",
	},
	inception: {
		name: "Inception",
		host: "api.inceptionlabs.ai",
		check: "https://api.inceptionlabs.ai/v1/models",
	},
	inceptron: {
		name: "Inceptron",
		host: "api.inceptron.io",
		check: "https://api.inceptron.io/v1/models",
	},
	inco: {
		name: "Inco",
		host: "api.inco.ai",
		check: "https://api.inco.ai/v1/models",
	},
	infer: { name: "Infer by Flow7", host: "infer.flow7.org" },
	inferall: {
		name: "InferAll",
		host: "api.inferall.ai",
		check: "https://api.inferall.ai/v1/models",
	},
	inference: {
		name: "Inference",
		host: "api.inference.net",
		check: "https://api.inference.net/v1/models",
	},
	"inference-coop": {
		name: "Inference Cooperative",
		host: "gateway.inference.coop",
		check: "https://gateway.inference.coop/v1/models",
	},
	inferenceapis: {
		name: "Inference APIs",
		host: "api.inferenceapis.com",
		check: "https://api.inferenceapis.com/v1/models",
	},
	inferris: {
		name: "Inferris",
		host: "api.inferris.ai",
		check: "https://api.inferris.ai/v1/models",
	},
	infersia: {
		name: "Infersia",
		host: "api.infersia.com",
		check: "https://api.infersia.com/v1/models",
	},
	inferx: {
		name: "InferX",
		host: "model.inferx.net",
		check: "https://model.inferx.net/endpoints/v1/models",
	},
	"io-net": {
		name: "IO.NET",
		host: "api.intelligence.io.solutions",
		check: "https://api.intelligence.io.solutions/api/v1/models",
	},
	isoquant: {
		name: "Isoquant",
		host: "api.isoquant.ai",
		check: "https://api.isoquant.ai/v1/models",
	},
	iteracompute: {
		name: "IteraCompute",
		host: "api.iteracompute.com",
		check: "https://api.iteracompute.com/v1/models",
	},
	jalapeno: {
		name: "Jalapeno Cloud",
		host: "api.jalapeno-cloud.ai",
		check: "https://api.jalapeno-cloud.ai/v1/models",
	},
	jiekou: {
		name: "Jiekou.AI",
		host: "api.jiekou.ai",
		check: "https://api.jiekou.ai/openai/models",
	},
	joingonka: {
		name: "JoinGonka",
		host: "gate.joingonka.ai",
		check: "https://gate.joingonka.ai/v1/models",
	},
	jzstoken: {
		name: "JZSTOKEN",
		host: "jzstoken.com",
		check: "https://jzstoken.com/api/v1/models",
	},
	keln: {
		name: "Keln",
		host: "api.keln.ai",
		check: "https://api.keln.ai/v1/models",
	},
	kenari: {
		name: "Kenari",
		host: "kenari.id",
		check: "https://kenari.id/v1/models",
	},
	kilo: {
		name: "Kilo Gateway",
		host: "api.kilo.ai",
		check: "https://api.kilo.ai/api/gateway/models",
	},
	kimchi: {
		name: "Kimchi Inference",
		host: "llm.kimchi.dev",
		check: "https://llm.kimchi.dev/openai/v1/models",
	},
	"kimi-code-plan-cn": {
		name: "Kimi For Coding (kimi.com)",
		host: "api.kimi.com",
		check: "https://api.kimi.com/coding/v1/models",
	},
	"kimi-code-plan-global": {
		name: "Kimi For Coding (kimi.ai)",
		host: "api.kimi.ai",
		check: "https://api.kimi.ai/coding/v1/models",
	},
	kitani: {
		name: "Kitani",
		host: "api.kitani.ai",
		check: "https://api.kitani.ai/v1/models",
	},
	klavo: {
		name: "Klavo AI",
		host: "api.klavo.ru",
		check: "https://api.klavo.ru/v1/models",
	},
	klokintegration: {
		name: "klokintegration.se",
		host: "api-gw.klok.ipaas.se",
		check: "https://api-gw.klok.ipaas.se/proxy/kloker-key/v1/models",
	},
	korouter: {
		name: "KoRouter",
		host: "korouter.ai",
		check: "https://korouter.ai/v1/models",
	},
	kosmik: {
		name: "Kosmik Compute",
		host: "api.koscompute.com",
		check: "https://api.koscompute.com/v1/models",
	},
	"kuae-cloud-coding-plan": {
		name: "KUAE Cloud Coding Plan",
		host: "coding-plan-endpoint.kuaecloud.net",
		check: "https://coding-plan-endpoint.kuaecloud.net/v1/models",
	},
	kunavo: {
		name: "Kunavo",
		host: "api.kunavo.com",
		check: "https://api.kunavo.com/v1/models",
	},
	liquid: {
		name: "Liquid Inference",
		host: "router.inference.ai.exchange",
		check: "https://router.inference.ai.exchange/v1/models",
	},
	lithosai: {
		name: "LithosAI",
		host: "api.lithosai.cloud",
		check: "https://api.lithosai.cloud/v1/models",
	},
	llmgateway: {
		name: "DevPass (LLM Gateway)",
		host: "api.llmgateway.io",
		check: "https://api.llmgateway.io/v1/models",
	},
	"llmgateway-providers": {
		name: "LLM Gateway",
		host: "api.llmgateway.io",
		check: "https://api.llmgateway.io/v1/models",
	},
	llmtr: {
		name: "LLMTR",
		host: "llmtr.com",
		check: "https://llmtr.com/v1/models",
	},
	lmstudio: {
		name: "LMStudio",
		host: "127.0.0.1",
		check: "http://127.0.0.1:1234/v1/models",
	},
	logits: {
		name: "Logits",
		host: "api.logits.com",
		check: "https://api.logits.com/v1/models",
	},
	longcat: {
		name: "LongCat",
		host: "api.longcat.chat",
		check: "https://api.longcat.chat/openai/models",
	},
	lowrouter: {
		name: "LowRouter",
		host: "api.lowrouter.ai",
		check: "https://api.lowrouter.ai/v1/models",
	},
	lucidquery: {
		name: "LucidQuery",
		host: "api.lucidquery.com",
		check: "https://api.lucidquery.com/v1/models",
	},
	lyceum: {
		name: "Lyceum",
		host: "api.lyceum.technology",
		check: "https://api.lyceum.technology/openai/v1/models",
	},
	lynkr: {
		name: "Lynkr",
		host: "127.0.0.1",
		check: "http://127.0.0.1:8081/v1/models",
	},
	mallard: {
		name: "Mallard AI",
		host: "api.mallardai.co.uk",
		check: "https://api.mallardai.co.uk/v1/models",
	},
	meganova: {
		name: "Meganova",
		host: "api.meganova.ai",
		check: "https://api.meganova.ai/v1/models",
	},
	melious: {
		name: "Melious",
		host: "api.melious.ai",
		check: "https://api.melious.ai/v1/models",
	},
	meta: { name: "Meta", host: "api.meta.ai" },
	minimax: { name: "MiniMax (minimax.io)", host: "api.minimax.io" },
	"minimax-cn": { name: "MiniMax (minimax.cn)", host: "api.minimax.cn" },
	"minimax-cn-coding-plan": {
		name: "MiniMax Token Plan (minimax.cn)",
		host: "api.minimax.cn",
	},
	"minimax-coding-plan": {
		name: "MiniMax Token Plan (minimax.io)",
		host: "api.minimax.io",
	},
	mistral: {
		name: "Mistral",
		host: "api.mistral.ai",
		check: "https://api.mistral.ai/v1/models",
	},
	mixlayer: {
		name: "Mixlayer",
		host: "models.mixlayer.ai",
		check: "https://models.mixlayer.ai/v1/models",
	},
	moark: {
		name: "Moark",
		host: "moark.com",
		check: "https://moark.com/v1/models",
	},
	modal: {
		name: "Modal",
		host: "inference.us-west.modal.direct",
		check: "https://inference.us-west.modal.direct/v1/models",
	},
	"model-oracle-ai": {
		name: "Model Oracle AI",
		host: "api.modeloracle.com",
		check: "https://api.modeloracle.com/api/v1/models",
	},
	modelis: {
		name: "Modelis",
		host: "modelishub.com",
		check: "https://modelishub.com/v1/models",
	},
	modelscope: {
		name: "ModelScope",
		host: "api-inference.modelscope.cn",
		check: "https://api-inference.modelscope.cn/v1/models",
	},
	modular: {
		name: "Modular",
		host: "api.modular.com",
		check: "https://api.modular.com/v1/models",
	},
	moneo: {
		name: "Moneo",
		host: "api.moneo.one",
		check: "https://api.moneo.one/v1/models",
	},
	moonshotai: {
		name: "Moonshot AI",
		host: "api.moonshot.ai",
		check: "https://api.moonshot.ai/v1/models",
	},
	"moonshotai-cn": {
		name: "Moonshot AI (China)",
		host: "api.moonshot.cn",
		check: "https://api.moonshot.cn/v1/models",
	},
	morph: {
		name: "Morph",
		host: "api.morphllm.com",
		check: "https://api.morphllm.com/v1/models",
	},
	munito: {
		name: "Munito AI",
		host: "api.munito.ai",
		check: "https://api.munito.ai/inference/v1/models",
	},
	"munito-eu": {
		name: "Munito AI (EU)",
		host: "api.eu.munito.ai",
		check: "https://api.eu.munito.ai/inference/v1/models",
	},
	nan: {
		name: "NaN",
		host: "api.nan.builders",
		check: "https://api.nan.builders/v1/models",
	},
	"nano-gpt": {
		name: "NanoGPT",
		host: "nano-gpt.com",
		check: "https://nano-gpt.com/api/v1/models",
	},
	nearai: {
		name: "NEAR AI Cloud",
		host: "cloud-api.near.ai",
		check: "https://cloud-api.near.ai/v1/models",
	},
	nebius: {
		name: "Nebius Token Factory",
		host: "api.tokenfactory.nebius.com",
		check: "https://api.tokenfactory.nebius.com/v1/models",
	},
	neosmith: { name: "NeoSmith", host: "router.neosmith.ai" },
	neuralwatt: {
		name: "Neuralwatt",
		host: "api.neuralwatt.com",
		check: "https://api.neuralwatt.com/v1/models",
	},
	nodecode: {
		name: "Nodecode",
		host: "api.nodecode.ai",
		check: "https://api.nodecode.ai/v1/models",
	},
	nokeep: {
		name: "nokeep",
		host: "nokeep.ai",
		check: "https://nokeep.ai/v1/models",
	},
	nova: {
		name: "Nova",
		host: "api.nova.amazon.com",
		check: "https://api.nova.amazon.com/v1/models",
	},
	"novita-ai": {
		name: "Novita AI",
		host: "api.novita.ai",
		check: "https://api.novita.ai/openai/models",
	},
	nvidia: {
		name: "Nvidia",
		host: "integrate.api.nvidia.com",
		check: "https://integrate.api.nvidia.com/v1/models",
	},
	oathbreaker: {
		name: "Oathbreaker AI",
		host: "oathbreaker.ai",
		check: "https://oathbreaker.ai/v1/models",
	},
	obscurify: {
		name: "Obscurify.ai",
		host: "obscurify.ai",
		check: "https://obscurify.ai/v1/models",
	},
	oci: {
		name: "OCI Generative AI",
		host: "inference.generativeai.us-chicago-1.oci.oraclecloud.com",
		check:
			"https://inference.generativeai.us-chicago-1.oci.oraclecloud.com/openai/v1/models",
	},
	ofox: {
		name: "Ofox",
		host: "api.ofox.ai",
		check: "https://api.ofox.ai/v1/models",
	},
	"ollama-cloud": {
		name: "Ollama Cloud",
		host: "ollama.com",
		check: "https://ollama.com/v1/models",
	},
	openai: {
		name: "OpenAI",
		host: "api.openai.com",
		check: "https://api.openai.com/v1/models",
	},
	opencode: {
		name: "OpenCode",
		host: "opencode.ai",
		check: "https://opencode.ai/inference/openai/v1/models",
	},
	"opencode-go": {
		name: "OpenCode Go",
		host: "opencode.ai",
		check: "https://opencode.ai/inference/go/openai/v1/models",
	},
	openreason: {
		name: "OpenReason",
		host: "api.openreason.app",
		check: "https://api.openreason.app/v1/models",
	},
	openrouter: {
		name: "OpenRouter",
		host: "openrouter.ai",
		check: "https://openrouter.ai/api/v1/key",
	},
	opper: {
		name: "Opper",
		host: "api.opper.ai",
		check: "https://api.opper.ai/v3/compat/models",
	},
	orcarouter: {
		name: "OrcaRouter",
		host: "api.orcarouter.ai",
		check: "https://api.orcarouter.ai/v1/models",
	},
	outerlabs: {
		name: "Outer Labs",
		host: "api.outerlabs.ai",
		check: "https://api.outerlabs.ai/v1/models",
	},
	ovhcloud: {
		name: "OVHcloud AI Endpoints",
		host: "oai.endpoints.kepler.ai.cloud.ovh.net",
		check: "https://oai.endpoints.kepler.ai.cloud.ovh.net/v1/models",
	},
	paraloncloud: {
		name: "ParalonCloud",
		host: "paraloncloud.com",
		check: "https://paraloncloud.com/v1/models",
	},
	pareto: {
		name: "Pareto Inference",
		host: "api.paretoinference.com",
		check: "https://api.paretoinference.com/v1/models",
	},
	pendra: {
		name: "Pendra",
		host: "api.pendra.ai",
		check: "https://api.pendra.ai/api/v1/models",
	},
	"perplexity-agent": { name: "Perplexity Agent", host: "api.perplexity.ai" },
	phala: {
		name: "Phala",
		host: "inference.phala.com",
		check: "https://inference.phala.com/v1/models",
	},
	phase: {
		name: "Phase Router",
		host: "router.phase.xyz",
		check: "https://router.phase.xyz/v1/models",
	},
	pioneer: {
		name: "Pioneer",
		host: "api.fastino.ai",
		check: "https://api.fastino.ai/v1/models",
	},
	poe: {
		name: "Poe",
		host: "api.poe.com",
		check: "https://api.poe.com/v1/models",
	},
	poolside: {
		name: "Poolside",
		host: "inference.poolside.ai",
		check: "https://inference.poolside.ai/v1/models",
	},
	powerspring: {
		name: "Powerspring",
		host: "api.powerspring.eu",
		check: "https://api.powerspring.eu/v1/models",
	},
	primalabs: {
		name: "PrimaLabs",
		host: "api.primalabs.ai",
		check: "https://api.primalabs.ai/v1/models",
	},
	prime: {
		name: "Prime Inference",
		host: "api.pinference.ai",
		check: "https://api.pinference.ai/api/v1/models",
	},
	"privatemode-ai": {
		name: "Privatemode",
		host: "localhost",
		check: "http://localhost:8080/v1/models",
	},
	proxystacks: {
		name: "ProxyStacks Relay",
		host: "proxystacks.com",
		check: "https://proxystacks.com/v1/models",
	},
	"qihang-ai": {
		name: "QiHang",
		host: "api.qhaigc.net",
		check: "https://api.qhaigc.net/v1/models",
	},
	"qiniu-ai": {
		name: "Qiniu",
		host: "api.qnaigc.com",
		check: "https://api.qnaigc.com/v1/models",
	},
	rayline: { name: "Rayline", host: "api.rayline.ai" },
	reflection: {
		name: "Reflection",
		host: "api.reflection.ai",
		check: "https://api.reflection.ai/openai/v1/models",
	},
	refuseless: {
		name: "Refuseless",
		host: "api.refuseless.com",
		check: "https://api.refuseless.com/v1/models",
	},
	"regolo-ai": {
		name: "Regolo AI",
		host: "api.regolo.ai",
		check: "https://api.regolo.ai/v1/models",
	},
	requesty: {
		name: "Requesty",
		host: "router.requesty.ai",
		check: "https://router.requesty.ai/v1/models",
	},
	"routing-run": {
		name: "routing.run",
		host: "api.routing.run",
		check: "https://api.routing.run/v1/models",
	},
	ruapi: {
		name: "RuAPI",
		host: "www.ruapi.ai",
		check: "https://www.ruapi.ai/v1/models",
	},
	runcrate: {
		name: "Runcrate",
		host: "api.runcrate.ai",
		check: "https://api.runcrate.ai/v1/models",
	},
	runinfra: {
		name: "RunInfra",
		host: "api.runinfra.ai",
		check: "https://api.runinfra.ai/v1/models",
	},
	sagg: {
		name: "SAGG",
		host: "api.privatedeskai.com",
		check: "https://api.privatedeskai.com/v1/models",
	},
	sakana: {
		name: "Sakana AI",
		host: "api.sakana.ai",
		check: "https://api.sakana.ai/v1/models",
	},
	sambanova: {
		name: "SambaNova",
		host: "api.sambanova.ai",
		check: "https://api.sambanova.ai/v1/models",
	},
	sandbase: {
		name: "SandBase",
		host: "api.sandbase.ai",
		check: "https://api.sandbase.ai/v1/models",
	},
	sarvam: {
		name: "Sarvam AI",
		host: "api.sarvam.ai",
		check: "https://api.sarvam.ai/v2/models",
	},
	scaleway: {
		name: "Scaleway",
		host: "api.scaleway.ai",
		check: "https://api.scaleway.ai/v1/models",
	},
	"scnet-token-plan": {
		name: "SCNet Token Plan",
		host: "api.scnet.cn",
		check: "https://api.scnet.cn/api/llm/v1/models",
	},
	"scx-ai": {
		name: "SCX.ai",
		host: "api.scx.ai",
		check: "https://api.scx.ai/v1/models",
	},
	sensenova: {
		name: "SenseNova (China)",
		host: "token.sensenova.cn",
		check: "https://token.sensenova.cn/v1/models",
	},
	siliconflow: {
		name: "SiliconFlow",
		host: "api.siliconflow.com",
		check: "https://api.siliconflow.com/v1/models",
	},
	"siliconflow-cn": {
		name: "SiliconFlow (China)",
		host: "api.siliconflow.cn",
		check: "https://api.siliconflow.cn/v1/models",
	},
	sokkan: {
		name: "SOKKAN Router",
		host: "router.sokkan.ch",
		check: "https://router.sokkan.ch/v1/models",
	},
	sparrowcodes: {
		name: "SparrowCodes",
		host: "api.sparrowcodes.com",
		check: "https://api.sparrowcodes.com/v1/models",
	},
	stackit: {
		name: "STACKIT",
		host: "api.openai-compat.model-serving.eu01.onstackit.cloud",
		check:
			"https://api.openai-compat.model-serving.eu01.onstackit.cloud/v1/models",
	},
	standardcompute: {
		name: "Standard Compute",
		host: "api.stdcmpt.com",
		check: "https://api.stdcmpt.com/v1/models",
	},
	steadyrouter: {
		name: "SteadyRouter",
		host: "api.steadyrouter.com",
		check: "https://api.steadyrouter.com/v1/models",
	},
	stepfun: {
		name: "StepFun (China)",
		host: "api.stepfun.com",
		check: "https://api.stepfun.com/v1/models",
	},
	"stepfun-ai": {
		name: "StepFun (Global)",
		host: "api.stepfun.ai",
		check: "https://api.stepfun.ai/v1/models",
	},
	"stepfun-ai-step-plan": {
		name: "StepFun Step Plan (Global)",
		host: "api.stepfun.ai",
		check: "https://api.stepfun.ai/step_plan/v1/models",
	},
	"stepfun-step-plan": {
		name: "StepFun Step Plan (China)",
		host: "api.stepfun.com",
		check: "https://api.stepfun.com/step_plan/v1/models",
	},
	"stepping-stone": {
		name: "stepping stone AG",
		host: "llm.stoney-cloud.com",
		check: "https://llm.stoney-cloud.com/v1/models",
	},
	subconscious: { name: "Subconscious", host: "api.subconscious.dev" },
	submodel: {
		name: "submodel",
		host: "llm.submodel.ai",
		check: "https://llm.submodel.ai/v1/models",
	},
	subq: {
		name: "SubQ",
		host: "api.subq.ai",
		check: "https://api.subq.ai/v1/models",
	},
	"superbot-gg": {
		name: "superbot",
		host: "api.superbot.gg",
		check: "https://api.superbot.gg/v1/models",
	},
	synthetic: {
		name: "Synthetic",
		host: "api.synthetic.new",
		check: "https://api.synthetic.new/openai/v1/models",
	},
	synthorai: {
		name: "Synthorai",
		host: "synthorai.io",
		check: "https://synthorai.io/v1/models",
	},
	teamorouter: {
		name: "TeamoRouter",
		host: "api.teamorouter.com",
		check: "https://api.teamorouter.com/v1/models",
	},
	"teapot-router": {
		name: "Teapot Router",
		host: "api.teapotrouter.com",
		check: "https://api.teapotrouter.com/v1/models",
	},
	"tencent-coding-plan": {
		name: "Tencent Coding Plan (China)",
		host: "api.lkeap.cloud.tencent.com",
		check: "https://api.lkeap.cloud.tencent.com/coding/v3/models",
	},
	"tencent-token-plan": {
		name: "Tencent Token Plan",
		host: "tokenhub.tencentmaas.com",
		check: "https://tokenhub.tencentmaas.com/plan/v3/models",
	},
	"tencent-token-plan-intl": {
		name: "Tencent Token Plan (International)",
		host: "tokenhub-intl.tencentcloudmaas.com",
		check: "https://tokenhub-intl.tencentcloudmaas.com/plan/v3/models",
	},
	"tencent-tokenhub": {
		name: "Tencent TokenHub",
		host: "tokenhub.tencentmaas.com",
		check: "https://tokenhub.tencentmaas.com/v1/models",
	},
	tensorx: {
		name: "TensorX",
		host: "api.tensorx.ai",
		check: "https://api.tensorx.ai/v1/models",
	},
	tenstorrent: {
		name: "Tenstorrent",
		host: "console.tenstorrent.com",
		check: "https://console.tenstorrent.com/v1/models",
	},
	"the-grid-ai": {
		name: "The Grid AI",
		host: "api.thegrid.ai",
		check: "https://api.thegrid.ai/v1/models",
	},
	therouter: {
		name: "TheRouter",
		host: "api.therouter.ai",
		check: "https://api.therouter.ai/v1/models",
	},
	thinkingmachines: {
		name: "Thinking Machines",
		host: "tinker.thinkingmachines.dev",
	},
	tinfoil: {
		name: "Tinfoil",
		host: "inference.tinfoil.sh",
		check: "https://inference.tinfoil.sh/v1/models",
	},
	toapis: {
		name: "ToAPIs",
		host: "toapis.com",
		check: "https://toapis.com/v1/models",
	},
	togetherai: {
		name: "Together AI",
		host: "api.together.xyz",
		check: "https://api.together.xyz/v1/models",
	},
	tokengo: {
		name: "TokenGo",
		host: "api.tokengo.com",
		check: "https://api.tokengo.com/v1/models",
	},
	tokenharbor: {
		name: "Token Harbor",
		host: "tokenharbor.ai",
		check: "https://tokenharbor.ai/v1/models",
	},
	tokenify: {
		name: "Tokenify",
		host: "api.tokenify.dev",
		check: "https://api.tokenify.dev/v1/models",
	},
	tokenlab: {
		name: "TokenLab",
		host: "api.tokenlab.sh",
		check: "https://api.tokenlab.sh/v1/models",
	},
	tokenrouter: {
		name: "TokenRouter",
		host: "api.tokenrouter.com",
		check: "https://api.tokenrouter.com/v1/models",
	},
	tokenwatt: {
		name: "TokenWatt",
		host: "api.tokenwatt.io",
		check: "https://api.tokenwatt.io/v1/models",
	},
	trustedrouter: {
		name: "TrustedRouter",
		host: "api.trustedrouter.com",
		check: "https://api.trustedrouter.com/v1/models",
	},
	trustedtokens: {
		name: "TrustedTokens",
		host: "api.trustedtokens.eu",
		check: "https://api.trustedtokens.eu/v1/models",
	},
	"umans-ai": {
		name: "Umans AI",
		host: "api.code.umans.ai",
		check: "https://api.code.umans.ai/v1/models",
	},
	"umans-ai-coding-plan": {
		name: "Umans AI Coding Plan",
		host: "api.code.umans.ai",
		check: "https://api.code.umans.ai/v1/models",
	},
	unbiased: {
		name: "Pareto by Unbiased",
		host: "api.unbiased.ai",
		check: "https://api.unbiased.ai/v1/models",
	},
	uncensuredai: {
		name: "UncensuredAI",
		host: "uncensuredai.com",
		check: "https://uncensuredai.com/v1/models",
	},
	unorouter: {
		name: "UnoRouter",
		host: "api.unorouter.com",
		check: "https://api.unorouter.com/v1/models",
	},
	unrestricted: {
		name: "Unrestricted",
		host: "api.unrestricted.sh",
		check: "https://api.unrestricted.sh/v1/models",
	},
	uplinkswitch: {
		name: "UplinkSwitch",
		host: "api.uplinkswitch.com",
		check: "https://api.uplinkswitch.com/v1/models",
	},
	upstage: {
		name: "Upstage",
		host: "api.upstage.ai",
		check: "https://api.upstage.ai/v1/solar/models",
	},
	vancine: {
		name: "Vancine",
		host: "vancine.com",
		check: "https://vancine.com/v1/models",
	},
	vercel: { name: "Vercel AI Gateway", host: "ai-gateway.vercel.sh" },
	verda: {
		name: "Verda",
		host: "inference.verda.com",
		check: "https://inference.verda.com/v1/models",
	},
	vispark: {
		name: "Vispark",
		host: "api.lab.vispark.in",
		check: "https://api.lab.vispark.in/v1/models",
	},
	vivgrid: { name: "Vivgrid", host: "api.vivgrid.com" },
	volcengine: {
		name: "Volcengine Ark",
		host: "ark.cn-beijing.volces.com",
		check: "https://ark.cn-beijing.volces.com/api/v3/models",
	},
	"volcengine-coding-plan": {
		name: "Volcengine Ark Coding Plan",
		host: "ark.cn-beijing.volces.com",
		check: "https://ark.cn-beijing.volces.com/api/coding/v3/models",
	},
	vultr: {
		name: "Vultr",
		host: "api.vultrinference.com",
		check: "https://api.vultrinference.com/v1/models",
	},
	"wafer.ai": {
		name: "Wafer",
		host: "pass.wafer.ai",
		check: "https://pass.wafer.ai/v1/models",
	},
	wallaby: {
		name: "Wallaby",
		host: "api.wallabytoken.com",
		check: "https://api.wallabytoken.com/v1/models",
	},
	wally: {
		name: "Wally",
		host: "inference.runanywhere.ai",
		check: "https://inference.runanywhere.ai/v1/models",
	},
	wandb: {
		name: "CoreWeave",
		host: "api.inference.wandb.ai",
		check: "https://api.inference.wandb.ai/v1/models",
	},
	watt: {
		name: "Watt Cloud",
		host: "api.watt-cloud.com",
		check: "https://api.watt-cloud.com/v1/models",
	},
	xai: { name: "xAI", host: "api.x.ai", check: "https://api.x.ai/v1/models" },
	xiaomi: {
		name: "Xiaomi",
		host: "api.xiaomimimo.com",
		check: "https://api.xiaomimimo.com/v1/models",
	},
	"xiaomi-token-plan-ams": {
		name: "Xiaomi Token Plan (Europe)",
		host: "token-plan-ams.xiaomimimo.com",
		check: "https://token-plan-ams.xiaomimimo.com/v1/models",
	},
	"xiaomi-token-plan-cn": {
		name: "Xiaomi Token Plan (China)",
		host: "token-plan-cn.xiaomimimo.com",
		check: "https://token-plan-cn.xiaomimimo.com/v1/models",
	},
	"xiaomi-token-plan-sgp": {
		name: "Xiaomi Token Plan (Singapore)",
		host: "token-plan-sgp.xiaomimimo.com",
		check: "https://token-plan-sgp.xiaomimimo.com/v1/models",
	},
	xpersona: {
		name: "Xpersona",
		host: "www.xpersona.co",
		check: "https://www.xpersona.co/v1/models",
	},
	xxapi: {
		name: "xxapi",
		host: "xxapi.ai",
		check: "https://xxapi.ai/v1/models",
	},
	zai: {
		name: "Z.AI",
		host: "api.z.ai",
		check: "https://api.z.ai/api/paas/v4/models",
	},
	"zai-coding-plan": {
		name: "Z.AI Coding Plan",
		host: "api.z.ai",
		check: "https://api.z.ai/api/coding/paas/v4/models",
	},
	zeldoc: {
		name: "Zeldoc",
		host: "api.zeldoc.ai",
		check: "https://api.zeldoc.ai/v1/models",
	},
	zenifra: {
		name: "Zenifra",
		host: "ai.zenifra.com",
		check: "https://ai.zenifra.com/v1/models",
	},
	zenmux: {
		name: "ZenMux",
		host: "zenmux.ai",
		check: "https://zenmux.ai/api/v1/models",
	},
	zerogpu: {
		name: "ZeroGPU",
		host: "api.zerogpu.ai",
		check: "https://api.zerogpu.ai/v1/models",
	},
	zhipuai: {
		name: "Zhipu AI",
		host: "open.bigmodel.cn",
		check: "https://open.bigmodel.cn/api/paas/v4/models",
	},
	"zhipuai-coding-plan": {
		name: "Zhipu AI Coding Plan",
		host: "open.bigmodel.cn",
		check: "https://open.bigmodel.cn/api/coding/paas/v4/models",
	},
	zro: {
		name: "Zro",
		host: "zro.moonmath.ai",
		check: "https://zro.moonmath.ai/v1/models",
	},
};

/** The providers that need more than a key: an account, a region, a project. */
export const MORE_THAN_A_KEY: Record<string, string> = {
	"amazon-bedrock": "Amazon Bedrock",
	azure: "Azure",
	"azure-cognitive-services": "Azure Cognitive Services",
	"cloudflare-workers-ai": "Cloudflare Workers AI",
	databricks: "Databricks",
	"google-vertex": "Vertex",
	"google-vertex-anthropic": "Vertex (Anthropic)",
	infomaniak: "Infomaniak",
	neon: "Neon",
	"snowflake-cortex": "Snowflake Cortex",
};
