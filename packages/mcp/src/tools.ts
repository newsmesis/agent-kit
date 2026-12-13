// Tool definitions copied from the live server's tools/list (https://newsmesis.com/mcp), API version 1.1.0, 2026-12-13.
// `execution` is left out: "forbidden" is the protocol default.
// Keep in sync with the live server: scripts/smoke.mjs compares descriptions, annotations and both schemas.

export interface ToolDefinition {
  name: string;
  title: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  annotations: Record<string, unknown>;
}

export const TOOLS: ToolDefinition[] = [
  {
    "name": "search_stories",
    "title": "Search verified tech stories",
    "description": "Search Newsmesis's published, verified Silicon Valley tech stories by keyword. Returns up to `limit` story summaries (title, standfirst, desk, dates, confidence, claim counts by verdict, canonical and Markdown URLs) plus the total number of matches and a nextCursor to pass back as `cursor` for the next page (null on the last page). Every term must appear in a story; headline matches rank first, then the newest. Questions work too: function words are ignored, and when no story has every term the stories matching the most terms come back with matchMode \"partial\". Use it to find coverage of a company, product, person or event, then call get_story with a result's slug for the full text, sources and claim verdicts.",
    "inputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "query": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "description": "Keywords, e.g. \"Nvidia Blackwell\" or \"OpenAI coding agent\" (at most 200 characters)."
        },
        "limit": {
          "default": 10,
          "description": "How many stories to return, 1-20 (default 10).",
          "type": "integer",
          "minimum": 1,
          "maximum": 20
        },
        "desk": {
          "description": "Only stories on this desk: ai (Models, labs, agents and the products built on them); platforms (Apple, Google, Meta, Amazon, Microsoft and the apps billions of people use); chips (Semiconductors, data centers and the hardware under AI); startups (Funding rounds, valuations, acquisitions and IPOs); security (Breaches, vulnerabilities, privacy and the people exploiting them); policy (Regulators, courts, lawmakers and the rules tech has to follow).",
          "type": "string",
          "enum": [
            "ai",
            "platforms",
            "chips",
            "startups",
            "security",
            "policy"
          ]
        },
        "cursor": {
          "description": "Opaque cursor from a previous result's nextCursor, to fetch the next page of the same query. Omit for the first page.",
          "type": "string",
          "maxLength": 512
        }
      },
      "required": [
        "query"
      ]
    },
    "annotations": {
      "title": "Search verified tech stories",
      "readOnlyHint": true,
      "destructiveHint": false,
      "idempotentHint": true,
      "openWorldHint": false
    },
    "outputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "query": {
          "type": "string"
        },
        "desk": {
          "anyOf": [
            {
              "type": "string",
              "enum": [
                "ai",
                "platforms",
                "chips",
                "startups",
                "security",
                "policy"
              ]
            },
            {
              "type": "null"
            }
          ]
        },
        "total": {
          "type": "integer",
          "minimum": -9007199254740991,
          "maximum": 9007199254740991,
          "description": "Matches before the limit."
        },
        "matchMode": {
          "type": "string",
          "enum": [
            "all",
            "partial",
            "none"
          ]
        },
        "results": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "slug": {
                "type": "string",
                "description": "Pass to get_story."
              },
              "title": {
                "type": "string"
              },
              "description": {
                "type": "string",
                "description": "One-paragraph standfirst."
              },
              "url": {
                "type": "string",
                "description": "Canonical story URL to cite."
              },
              "markdownUrl": {
                "type": "string",
                "description": "The same story as Markdown."
              },
              "publishedAt": {
                "type": "string",
                "description": "ISO 8601, when Newsmesis published it."
              },
              "modifiedAt": {
                "type": "string",
                "description": "ISO 8601, last update."
              },
              "desk": {
                "anyOf": [
                  {
                    "type": "object",
                    "properties": {
                      "slug": {
                        "type": "string",
                        "enum": [
                          "ai",
                          "platforms",
                          "chips",
                          "startups",
                          "security",
                          "policy"
                        ]
                      },
                      "label": {
                        "type": "string"
                      },
                      "url": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "slug",
                      "label",
                      "url"
                    ],
                    "additionalProperties": false
                  },
                  {
                    "type": "null"
                  }
                ],
                "description": "Primary desk, if any."
              },
              "desks": {
                "type": "array",
                "items": {
                  "type": "string",
                  "enum": [
                    "ai",
                    "platforms",
                    "chips",
                    "startups",
                    "security",
                    "policy"
                  ]
                }
              },
              "confidence": {
                "type": "string",
                "enum": [
                  "High",
                  "Medium",
                  "Developing"
                ],
                "description": "Story-level confidence."
              },
              "claimCounts": {
                "type": "object",
                "properties": {
                  "confirmed": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  },
                  "unconfirmed": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  },
                  "refuted": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  }
                },
                "required": [
                  "confirmed",
                  "unconfirmed",
                  "refuted"
                ],
                "additionalProperties": false,
                "description": "Reviewed claims by verdict."
              },
              "retracted": {
                "type": "boolean",
                "description": "True if Newsmesis retracted the story."
              }
            },
            "required": [
              "slug",
              "title",
              "description",
              "url",
              "markdownUrl",
              "publishedAt",
              "modifiedAt",
              "desk",
              "desks",
              "confidence",
              "claimCounts",
              "retracted"
            ],
            "additionalProperties": false
          }
        },
        "nextCursor": {
          "description": "Pass as `cursor` to get the next page of the same query; null on the last page.",
          "type": [
            "string",
            "null"
          ]
        }
      },
      "required": [
        "query",
        "desk",
        "total",
        "matchMode",
        "results",
        "nextCursor"
      ],
      "additionalProperties": false
    }
  },
  {
    "name": "latest_stories",
    "title": "Latest verified tech stories",
    "description": "List the newest published Newsmesis stories, newest first, optionally on one desk. Returns story summaries (title, standfirst, desk, dates, confidence, claim counts by verdict, canonical and Markdown URLs) and how many stories the desk or wire holds, plus a nextCursor to pass back as `cursor` for the next page (null on the last page). Use it for \"what is new in tech\" or to browse one beat; use search_stories to find a specific topic, and get_story for a story's full text.",
    "inputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "limit": {
          "default": 10,
          "description": "How many stories to return, 1-20 (default 10).",
          "type": "integer",
          "minimum": 1,
          "maximum": 20
        },
        "desk": {
          "description": "Only stories on this desk: ai (Models, labs, agents and the products built on them); platforms (Apple, Google, Meta, Amazon, Microsoft and the apps billions of people use); chips (Semiconductors, data centers and the hardware under AI); startups (Funding rounds, valuations, acquisitions and IPOs); security (Breaches, vulnerabilities, privacy and the people exploiting them); policy (Regulators, courts, lawmakers and the rules tech has to follow).",
          "type": "string",
          "enum": [
            "ai",
            "platforms",
            "chips",
            "startups",
            "security",
            "policy"
          ]
        },
        "cursor": {
          "description": "Opaque cursor from a previous result's nextCursor, to fetch the next page of the same query. Omit for the first page.",
          "type": "string",
          "maxLength": 512
        }
      }
    },
    "annotations": {
      "title": "Latest verified tech stories",
      "readOnlyHint": true,
      "destructiveHint": false,
      "idempotentHint": true,
      "openWorldHint": false
    },
    "outputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "desk": {
          "anyOf": [
            {
              "type": "string",
              "enum": [
                "ai",
                "platforms",
                "chips",
                "startups",
                "security",
                "policy"
              ]
            },
            {
              "type": "null"
            }
          ]
        },
        "total": {
          "type": "integer",
          "minimum": -9007199254740991,
          "maximum": 9007199254740991,
          "description": "Stories on the desk (or the whole wire)."
        },
        "results": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "slug": {
                "type": "string",
                "description": "Pass to get_story."
              },
              "title": {
                "type": "string"
              },
              "description": {
                "type": "string",
                "description": "One-paragraph standfirst."
              },
              "url": {
                "type": "string",
                "description": "Canonical story URL to cite."
              },
              "markdownUrl": {
                "type": "string",
                "description": "The same story as Markdown."
              },
              "publishedAt": {
                "type": "string",
                "description": "ISO 8601, when Newsmesis published it."
              },
              "modifiedAt": {
                "type": "string",
                "description": "ISO 8601, last update."
              },
              "desk": {
                "anyOf": [
                  {
                    "type": "object",
                    "properties": {
                      "slug": {
                        "type": "string",
                        "enum": [
                          "ai",
                          "platforms",
                          "chips",
                          "startups",
                          "security",
                          "policy"
                        ]
                      },
                      "label": {
                        "type": "string"
                      },
                      "url": {
                        "type": "string"
                      }
                    },
                    "required": [
                      "slug",
                      "label",
                      "url"
                    ],
                    "additionalProperties": false
                  },
                  {
                    "type": "null"
                  }
                ],
                "description": "Primary desk, if any."
              },
              "desks": {
                "type": "array",
                "items": {
                  "type": "string",
                  "enum": [
                    "ai",
                    "platforms",
                    "chips",
                    "startups",
                    "security",
                    "policy"
                  ]
                }
              },
              "confidence": {
                "type": "string",
                "enum": [
                  "High",
                  "Medium",
                  "Developing"
                ],
                "description": "Story-level confidence."
              },
              "claimCounts": {
                "type": "object",
                "properties": {
                  "confirmed": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  },
                  "unconfirmed": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  },
                  "refuted": {
                    "type": "integer",
                    "minimum": -9007199254740991,
                    "maximum": 9007199254740991
                  }
                },
                "required": [
                  "confirmed",
                  "unconfirmed",
                  "refuted"
                ],
                "additionalProperties": false,
                "description": "Reviewed claims by verdict."
              },
              "retracted": {
                "type": "boolean",
                "description": "True if Newsmesis retracted the story."
              }
            },
            "required": [
              "slug",
              "title",
              "description",
              "url",
              "markdownUrl",
              "publishedAt",
              "modifiedAt",
              "desk",
              "desks",
              "confidence",
              "claimCounts",
              "retracted"
            ],
            "additionalProperties": false
          }
        },
        "nextCursor": {
          "description": "Pass as `cursor` to get the next page of the same query; null on the last page.",
          "type": [
            "string",
            "null"
          ]
        }
      },
      "required": [
        "desk",
        "total",
        "results",
        "nextCursor"
      ],
      "additionalProperties": false
    }
  },
  {
    "name": "get_story",
    "title": "Get a story with sources and claim verdicts",
    "description": "Fetch one published Newsmesis story by slug (from search_stories or latest_stories, or a newsmesis.com/en/story/<slug> URL). Returns the full reader text (what happened, what we know, what we don't know, why it matters), every cited source as outlet and URL, the update log, and every reviewed claim with its verdict (confirmed, unconfirmed or refuted) and review URL. An unknown slug is an error that says so; search again to find the right slug.",
    "inputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "slug": {
          "type": "string",
          "minLength": 1,
          "maxLength": 200,
          "description": "The story slug, or the story's newsmesis.com URL."
        }
      },
      "required": [
        "slug"
      ]
    },
    "annotations": {
      "title": "Get a story with sources and claim verdicts",
      "readOnlyHint": true,
      "destructiveHint": false,
      "idempotentHint": true,
      "openWorldHint": false
    },
    "outputSchema": {
      "$schema": "http://json-schema.org/draft-07/schema#",
      "type": "object",
      "properties": {
        "slug": {
          "type": "string",
          "description": "Pass to get_story."
        },
        "title": {
          "type": "string"
        },
        "description": {
          "type": "string",
          "description": "One-paragraph standfirst."
        },
        "url": {
          "type": "string",
          "description": "Canonical story URL to cite."
        },
        "markdownUrl": {
          "type": "string",
          "description": "The same story as Markdown."
        },
        "publishedAt": {
          "type": "string",
          "description": "ISO 8601, when Newsmesis published it."
        },
        "modifiedAt": {
          "type": "string",
          "description": "ISO 8601, last update."
        },
        "desk": {
          "anyOf": [
            {
              "type": "object",
              "properties": {
                "slug": {
                  "type": "string",
                  "enum": [
                    "ai",
                    "platforms",
                    "chips",
                    "startups",
                    "security",
                    "policy"
                  ]
                },
                "label": {
                  "type": "string"
                },
                "url": {
                  "type": "string"
                }
              },
              "required": [
                "slug",
                "label",
                "url"
              ],
              "additionalProperties": false
            },
            {
              "type": "null"
            }
          ],
          "description": "Primary desk, if any."
        },
        "desks": {
          "type": "array",
          "items": {
            "type": "string",
            "enum": [
              "ai",
              "platforms",
              "chips",
              "startups",
              "security",
              "policy"
            ]
          }
        },
        "confidence": {
          "type": "string",
          "enum": [
            "High",
            "Medium",
            "Developing"
          ],
          "description": "Story-level confidence."
        },
        "claimCounts": {
          "type": "object",
          "properties": {
            "confirmed": {
              "type": "integer",
              "minimum": -9007199254740991,
              "maximum": 9007199254740991
            },
            "unconfirmed": {
              "type": "integer",
              "minimum": -9007199254740991,
              "maximum": 9007199254740991
            },
            "refuted": {
              "type": "integer",
              "minimum": -9007199254740991,
              "maximum": 9007199254740991
            }
          },
          "required": [
            "confirmed",
            "unconfirmed",
            "refuted"
          ],
          "additionalProperties": false,
          "description": "Reviewed claims by verdict."
        },
        "retracted": {
          "type": "boolean",
          "description": "True if Newsmesis retracted the story."
        },
        "kicker": {
          "type": "string"
        },
        "author": {
          "type": "string"
        },
        "sourceReportedAt": {
          "description": "When the source first reported it, if well before publication.",
          "type": "string"
        },
        "whatHappened": {
          "type": "string"
        },
        "whatWeKnow": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "whatWeDontKnow": {
          "type": "array",
          "items": {
            "type": "string"
          }
        },
        "whyItMatters": {
          "type": "string"
        },
        "factCheck": {
          "description": "Present when the story fact-checks a circulating claim.",
          "type": "object",
          "properties": {
            "claim": {
              "type": "string"
            },
            "verdict": {
              "type": "string"
            },
            "verdictLabel": {
              "type": "string"
            }
          },
          "required": [
            "claim",
            "verdict",
            "verdictLabel"
          ],
          "additionalProperties": false
        },
        "sources": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "outlet": {
                "type": "string"
              },
              "url": {
                "type": "string"
              },
              "kind": {
                "type": "string",
                "enum": [
                  "official",
                  "report",
                  "rumor",
                  "interpretation"
                ]
              },
              "title": {
                "type": "string"
              }
            },
            "required": [
              "outlet",
              "url",
              "kind"
            ],
            "additionalProperties": false
          }
        },
        "claims": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "id": {
                "type": "string"
              },
              "text": {
                "type": "string"
              },
              "status": {
                "type": "string",
                "enum": [
                  "confirmed",
                  "unconfirmed",
                  "refuted"
                ]
              },
              "statusLabel": {
                "type": "string"
              },
              "url": {
                "type": "string",
                "description": "The claim's review page."
              },
              "sourceUrls": {
                "type": "array",
                "items": {
                  "type": "string"
                }
              }
            },
            "required": [
              "id",
              "text",
              "status",
              "statusLabel",
              "url",
              "sourceUrls"
            ],
            "additionalProperties": false
          }
        },
        "updates": {
          "type": "array",
          "items": {
            "type": "object",
            "properties": {
              "at": {
                "type": "string"
              },
              "note": {
                "type": "string"
              }
            },
            "required": [
              "at",
              "note"
            ],
            "additionalProperties": false
          }
        },
        "corrections": {
          "type": "integer",
          "minimum": -9007199254740991,
          "maximum": 9007199254740991
        }
      },
      "required": [
        "slug",
        "title",
        "description",
        "url",
        "markdownUrl",
        "publishedAt",
        "modifiedAt",
        "desk",
        "desks",
        "confidence",
        "claimCounts",
        "retracted",
        "author",
        "whatHappened",
        "whatWeKnow",
        "whatWeDontKnow",
        "whyItMatters",
        "sources",
        "claims",
        "updates",
        "corrections"
      ],
      "additionalProperties": false
    }
  }
];
