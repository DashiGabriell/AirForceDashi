/**
 * MINUTAS — revisar com advogado antes de publicar.
 * Ao mudar um texto, atualize LEGAL_VERSION em packages/economy/src/legal.ts.
 */
import { LEGAL_MIN_AGE, LEGAL_PURCHASE_AGE } from "@afd/economy";

/** `address` vazio fica fora dos textos; o Decreto 7.962/2013 exige para vender online. */
export const OPERATOR = {
  name: "Gabriel Santos",
  taxId: "CPF 411.282.538-28",
  address: "",
  email: "dashicorporate@gmail.com",
};

export type LegalDocId = "terms" | "privacy" | "purchases" | "credits";

export interface LegalDoc {
  id: LegalDocId;
  title: string;
  sections: { heading: string; text: string[] }[];
}

const WHO = `${[OPERATOR.name, OPERATOR.taxId, OPERATOR.address].filter(Boolean).join(", ")}. Contato: ${OPERATOR.email}.`;

export const LEGAL_DOCS: Record<LegalDocId, LegalDoc> = {
  terms: {
    id: "terms",
    title: "Termos de Uso",
    sections: [
      {
        heading: "1. Quem oferece o jogo",
        text: [`O Air Force Dashi é operado por ${WHO}`],
      },
      {
        heading: "2. Aceite e idade",
        text: [
          "Ao criar uma conta ou jogar como convidado, você aceita estes termos.",
          `A idade mínima é ${LEGAL_MIN_AGE} anos. Menores de 18 anos precisam da autorização e do acompanhamento de um responsável, que aceita estes termos junto.`,
          `Compras com dinheiro só podem ser feitas por quem tem ${LEGAL_PURCHASE_AGE} anos ou mais.`,
        ],
      },
      {
        heading: "3. Conta",
        text: [
          "Você responde pelo que for feito na sua conta. Guarde a senha e não compartilhe o acesso. Vender, comprar ou emprestar contas não é permitido.",
          "A conta de convidado fica ligada a este navegador. Se os dados do navegador forem apagados, o progresso pode ser perdido.",
        ],
      },
      {
        heading: "4. Regras de conduta, nomes e voz",
        text: [
          "Não é permitido: assédio, ameaça, discurso de ódio, conteúdo sexual, exposição de dados de outras pessoas, aliciamento de menores, propaganda ou golpe. Isso vale para o callsign, o @ do Instagram, o feedback e o chat de voz.",
          "Também não é permitido trapacear, usar robôs, explorar falhas, alterar o cliente do jogo ou atacar os servidores.",
          "O chat de voz é opcional. Só ative se quiser falar e ouvir outros jogadores.",
          `Para denunciar um jogador ou um conteúdo, escreva para ${OPERATOR.email}.`,
        ],
      },
      {
        heading: "5. Itens virtuais e Dashi Coins",
        text: [
          "Dashi Coins, passes, aeronaves, pinturas e outros itens são licença de uso dentro do jogo. Não são dinheiro, não podem ser sacados, trocados fora do jogo ou transferidos.",
          "Preços, itens, balanceamento e recompensas podem mudar. Mudanças não afetam os direitos garantidos por lei sobre o que você comprou.",
        ],
      },
      {
        heading: "6. Versão beta e disponibilidade",
        text: [
          "O jogo está em desenvolvimento e pode ter falhas, interrupções e ajustes. Se um erro afetar itens comprados, fale com a gente para correção, reposição ou reembolso.",
        ],
      },
      {
        heading: "7. Suspensão e encerramento",
        text: [
          "Podemos advertir, suspender ou encerrar contas que descumpram estes termos. Você pode pedir a revisão da decisão e a exclusão da conta pelo e-mail de contato.",
        ],
      },
      {
        heading: "8. Propriedade intelectual",
        text: [
          "O jogo, sua marca e seu conteúdo são protegidos. Nomes de aeronaves e marcas de terceiros pertencem aos respectivos donos, e o jogo não é afiliado a fabricantes ou forças armadas.",
        ],
      },
      {
        heading: "9. Mudanças e lei aplicável",
        text: [
          "Quando estes termos mudarem, pediremos um novo aceite. Vale a lei brasileira, e o consumidor pode usar o foro do próprio domicílio.",
        ],
      },
    ],
  },
  privacy: {
    id: "privacy",
    title: "Política de Privacidade",
    sections: [
      {
        heading: "1. Controlador",
        text: [`${WHO} Esse e-mail também é o canal para assuntos de proteção de dados (LGPD).`],
      },
      {
        heading: "2. Dados que tratamos",
        text: [
          "Conta: e-mail, callsign e senha (guardada apenas como hash).",
          "Jogo: progresso, carteira, inventário, partidas, ranking, medalhas e configurações.",
          "Opcional: @ do Instagram, que só aparece no ranking se você deixar público.",
          "Feedback: a mensagem enviada, a tela, a versão do jogo, o navegador e o tamanho da janela.",
          "Técnico: endereço IP, usado para segurança e limite de abuso, e IP e navegador registrados no momento do aceite dos termos.",
          "Compras: valor, item e situação do pedido. Os dados do cartão ou do Pix ficam com a empresa de pagamento, não com o jogo.",
          "Voz: o áudio vai em tempo real para os outros jogadores e o servidor do jogo não o grava. Em conexão direta, seu IP pode ficar visível para quem está na conversa. Outros jogadores podem gravar o que ouvem.",
        ],
      },
      {
        heading: "3. Para que usamos",
        text: [
          "Executar o serviço que você pediu (conta, partidas e compras), proteger o jogo contra fraude e abuso, cumprir obrigações legais e melhorar o jogo.",
          "Não vendemos seus dados e não usamos publicidade comportamental.",
        ],
      },
      {
        heading: "4. Com quem compartilhamos",
        text: [
          "Supabase (banco de dados), Vercel (hospedagem do site e da API), o servidor das partidas multiplayer, InfinitePay (pagamento, que recebe seu callsign e e-mail) e Google Fonts (que recebe seu IP ao carregar as fontes).",
          "Alguns desses serviços podem processar dados fora do Brasil. Também podemos entregar dados quando houver obrigação legal ou ordem judicial.",
        ],
      },
      {
        heading: "5. O que fica público",
        text: ["Callsign, retrato e desempenho podem aparecer para outros jogadores no ranking e nas partidas."],
      },
      {
        heading: "6. Armazenamento no navegador",
        text: [
          "Usamos o armazenamento local do navegador para manter sua sessão, configurações e progresso. Não usamos cookies de publicidade nem ferramentas de rastreamento de terceiros.",
        ],
      },
      {
        heading: "7. Por quanto tempo",
        text: [
          "Mantemos os dados enquanto a conta existir. Registros de compra e de acesso são mantidos pelos prazos exigidos em lei, mesmo após a exclusão.",
        ],
      },
      {
        heading: "8. Crianças e adolescentes",
        text: [
          `O jogo não é destinado a menores de ${LEGAL_MIN_AGE} anos. O responsável por um menor pode pedir acesso, correção ou exclusão dos dados.`,
        ],
      },
      {
        heading: "9. Seus direitos",
        text: [
          `Você pode pedir confirmação, acesso, correção, portabilidade, anonimização, exclusão, informação sobre compartilhamento e revogação de consentimento escrevendo para ${OPERATOR.email}. Também pode reclamar à ANPD.`,
        ],
      },
    ],
  },
  purchases: {
    id: "purchases",
    title: "Política de Compras e Reembolso",
    sections: [
      {
        heading: "1. Vendedor",
        text: [WHO],
      },
      {
        heading: "2. Pagamento e entrega",
        text: [
          "Os preços são em reais. O pagamento é feito por Pix ou cartão na InfinitePay.",
          "O item entra na conta depois que o pagamento é confirmado. É preciso ter conta com e-mail.",
          `Só pessoas com ${LEGAL_PURCHASE_AGE} anos ou mais podem comprar.`,
        ],
      },
      {
        heading: "3. Arrependimento (7 dias)",
        text: [
          `Você pode desistir da compra em até 7 dias, conforme o art. 49 do Código de Defesa do Consumidor, escrevendo para ${OPERATOR.email} com o e-mail da conta e a data da compra.`,
          "O valor é devolvido pelo mesmo meio de pagamento, e os itens ou Dashi Coins daquela compra são retirados da conta.",
        ],
      },
      {
        heading: "4. Problemas na entrega",
        text: ["Se o pagamento foi debitado e o item não chegou, fale com a gente. Entregaremos o item ou devolveremos o valor."],
      },
      {
        heading: "5. Passe de temporada",
        text: [
          "O passe vale até o fim da temporada informada no jogo. Recompensas não alcançadas ou não resgatadas até o fim podem expirar.",
        ],
      },
      {
        heading: "6. Estorno indevido",
        text: ["Contestações fraudulentas podem levar à retirada dos itens e à suspensão da conta."],
      },
    ],
  },
  credits: {
    id: "credits",
    title: "Créditos e licenças",
    sections: [
      {
        heading: "Mapas",
        text: [
          "© OpenStreetMap contributors, sob a Open Database License (ODbL) 1.0.",
          "Copernicus DEM GLO-30 © DLR e.V. 2010–2014 e © Airbus Defence and Space GmbH 2014–2018, fornecido no âmbito do programa COPERNICUS pela União Europeia e pela ESA.",
        ],
      },
      {
        heading: "Modelos 3D",
        text: ["F-22 derivado de “F22 RAPTOR”, de sxnneh (Sketchfab Standard)."],
      },
      {
        heading: "Áudio",
        text: ["Efeitos de míssil e explosão de Kenney “Sci-Fi Sounds” (CC0). Trilhas criadas com Google Flow Music."],
      },
    ],
  },
};
